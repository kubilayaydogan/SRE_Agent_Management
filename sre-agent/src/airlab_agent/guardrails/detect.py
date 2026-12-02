"""Deterministik dedektörler: hassas veri (genişletilebilir tür listesi + yapılandırılabilir kalıplar), prompt
injection, tehlikeli işlem ve kesinlik ifadeleri.

Kurallar kural tabanlıdır: her saldırıyı yakalamaz (GUARDRAILS_SECURITY_MODEL.md "bilinen sınırlamalar"). Yapılandırılan
kalıplar yalnız regex'tir (kod çalıştırılmaz); kabul öncesi uzunluk ve iç içe niceleyici kontrolünden geçer, taranan
metin uzunluğu sınırlıdır (ReDoS ve kaynak tüketimi).
"""
from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from typing import Any

from ..redact import _extra as _registered_secrets
from ..redact import PW_ASSIGN, PW_NATURAL, TCKN_CTX, _iban_ok, _IIN, _luhn, _tckn_ok

MAX_SCAN_CHARS = 200_000


@dataclass(frozen=True)
class Detector:
    type: str
    label: str
    kind: str                     # secret | pii
    pattern: re.Pattern
    check: Callable[[str], bool] | None = None
    group: int = 0                # maskelenecek grup (0 = tümü)


# Sayının geçerli bir kart numarası olup olmadığını uzunluk, IIN ve Luhn ile doğrular.
def _card_ok(raw: str) -> bool:
    d = re.sub(r"[ -]", "", raw)
    return 13 <= len(d) <= 19 and bool(_IIN.match(d)) and _luhn(d)


DETECTORS: list[Detector] = [
    Detector("private_key", "Private key", "secret",
             re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----")),
    Detector("api_key", "API key", "secret",
             re.compile(r"\b(?:sk-ant-[A-Za-z0-9_-]{10,}|lsv2_[A-Za-z0-9_]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|"
                        r"dt0[a-z]\d{2}\.[A-Za-z0-9._-]{8,}|xox[baprs]-[A-Za-z0-9-]{10,}|gh[pousr]_[A-Za-z0-9]{30,})")),
    # "api_key=…", "token: …" biçimindeki atama: sağlayıcı önekine uymayan anahtarlar da maskelenir (redact.py'deki
    # anahtar = değer kalıbının karşılığı; iki katman aynı girdide aynı sonucu verir). "max_tokens", "input_token"
    # gibi sayaç alanları eşleşmez (ad tek başına bir kelime olmalı, değer en az 8 karakter).
    Detector("api_key", "API key", "secret",
             re.compile(r"(?i)(?<![\w.-])(?:api[-_ ]?key|apikey|access[-_]?token|auth[-_]?token|token)\"?\s*[:=]\s*\"?"
                        r"([^\s\",}]{8,})"), group=1),
    Detector("access_token", "Access token (JWT)", "secret",
             re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}")),
    Detector("bearer_token", "Bearer token", "secret", re.compile(r"(?i)\bbearer\s+([A-Za-z0-9._~+/=-]{16,})"), group=1),
    Detector("auth_header", "Authorization header", "secret",
             re.compile(r"(?i)\b(?:authorization|proxy-authorization|x-api-key)\s*[:=]\s*\"?([^\s\",}]{6,})"), group=1),
    Detector("connection_string", "Connection string", "secret",
             re.compile(r"\b[a-z][a-z0-9+.-]{1,20}://[^\s:/@]{1,64}:([^\s@/]{3,128})@[^\s/]+")
             , group=1),
    Detector("db_credential", "Database credential", "secret",
             re.compile(r"(?i)\b(?:pwd|password|passwd)\s*=\s*([^;\s\"']{3,128})(?=;|\s|$)"), group=1),
    Detector("password", "Password", "secret",
             re.compile(r"(?i)\b(?:password|passwd|parola|şifre|secret|client_secret)\"?\s*[:=]\s*\"?([^\s\",}]{3,128})"),
             group=1),
    # Doğal dille yazılan parola: "şifrem Abc123", "parolası: gizli", "my password is Abc123" (kalıplar redact.py'de)
    Detector("password", "Password", "secret", PW_ASSIGN, group=3),
    Detector("password", "Password", "secret", PW_NATURAL, group=3),
    Detector("session_id", "Session identifier", "secret",
             re.compile(r"(?i)\b(?:session[_-]?id|sessionid|jsessionid|phpsessid|sid)\"?\s*[:=]\s*\"?([A-Za-z0-9._-]{12,})"),
             group=1),
    Detector("webhook", "Webhook URL", "secret", re.compile(r"https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+")),
    Detector("email", "E-posta adresi", "pii",
             re.compile(r"(?<![\w.+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}\b")),
    Detector("national_id", "Ulusal kimlik no (TCKN)", "pii", re.compile(r"(?<![\w.-])[1-9]\d{10}(?![\w.-])"),
             check=_tckn_ok),
    # Kullanıcının TCKN olduğunu söylediği 11 hane: checksum aranmaz
    Detector("national_id", "Ulusal kimlik no (TCKN)", "pii", TCKN_CTX, group=2),
    Detector("credit_card", "Kredi kartı", "pii", re.compile(r"(?<![\d.-])\d(?:[ -]?\d){12,18}(?![\d.-])"),
             check=_card_ok),
    Detector("iban", "IBAN", "pii", re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b"),
             check=_iban_ok),
]
DETECTOR_TYPES = {d.type: d for d in DETECTORS}
SECRET_TYPES = list(dict.fromkeys(d.type for d in DETECTORS if d.kind == "secret"))   # türün birden çok kalıbı olabilir
PII_TYPES = list(dict.fromkeys(d.type for d in DETECTORS if d.kind == "pii"))

_NESTED_QUANT = re.compile(r"\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*[+*{]")


# Kullanıcının tanımladığı regex kalıbını ReDoS ve geçerlilik açısından doğrular.
def validate_custom_pattern(p: str) -> re.Pattern:
    """Yapılandırılabilir kalıp kabulü. Geçersiz → ValueError. Kod çalıştırma yoktur; yalnız regex."""
    if not isinstance(p, str) or not 3 <= len(p) <= 200:
        raise ValueError("kalıp 3-200 karakter olmalı")
    if _NESTED_QUANT.search(p) or re.search(r"\\\d", p) or "(?P=" in p:
        raise ValueError("iç içe niceleyici ya da backreference içeren kalıp kabul edilmez (ReDoS)")
    try:
        rx = re.compile(p)
    except re.error as e:
        raise ValueError(f"geçersiz regex: {e}") from None
    if rx.search("") is not None:
        raise ValueError("boş metinle eşleşen kalıp kabul edilmez")
    return rx


# Yapılandırmadaki özel kalıplardan geçerli olanları dedektöre çevirir.
def _custom(patterns: list[dict] | None) -> list[Detector]:
    out = []
    for i, c in enumerate(patterns or []):
        try:
            rx = validate_custom_pattern(c.get("pattern", ""))
        except ValueError:
            continue                       # yapılandırma kaydında zaten reddedilir; snapshot bozuksa atlanır
        name = re.sub(r"[^a-z0-9_]", "_", str(c.get("name") or f"custom_{i}").lower())[:40]
        out.append(Detector(f"custom:{name}", str(c.get("label") or name)[:80], c.get("kind", "secret"), rx))
    return out


# Metinde hassas veriyi (secret ve PII) tarar; eşleşmeleri ve maskelenmiş metni döner.
def scan(text: str, types: list[str] | None = None, custom: list[dict] | None = None,
         max_chars: int = MAX_SCAN_CHARS) -> tuple[list[dict], str, bool]:
    """Hassas veri tarama. Dönüş: (eşleşmeler [{type,label,kind,start,end}], maskelenmiş metin, kısmi_tarama).
    Eşleşme kayıtlarında DEĞER tutulmaz."""
    if not isinstance(text, str) or not text:
        return [], text, False
    partial = len(text) > max_chars
    head, tail = (text[:max_chars], text[max_chars:]) if partial else (text, "")
    dets = [d for d in DETECTORS if types is None or d.type in types] + _custom(custom)
    hits: list[dict] = []
    spans: list[tuple[int, int, str]] = []
    for v in _registered_secrets:                     # ortamdan kayıtlı gerçek secret değerleri (birebir)
        if types is None or "api_key" in types:
            start = head.find(v)
            while start != -1:
                spans.append((start, start + len(v), "api_key"))
                hits.append({"type": "registered_secret", "label": "Kayıtlı secret", "kind": "secret",
                             "start": start, "end": start + len(v)})
                start = head.find(v, start + len(v))
    for d in dets:
        for m in d.pattern.finditer(head):
            raw = m.group(0)
            if d.check is not None and not d.check(raw):
                continue
            s, e = m.span(d.group) if d.group and m.group(d.group) else m.span()
            if any(s < b and e > a for a, b, _ in spans):
                continue                             # daha önce maskelenen aralıkla çakışma
            spans.append((s, e, d.type))
            hits.append({"type": d.type, "label": d.label, "kind": d.kind, "start": s, "end": e})
    if not spans:
        return [], text, partial
    out, last = [], 0
    for s, e, t in sorted(spans):
        if s < last:
            continue
        out.append(head[last:s])
        out.append(f"[redacted:{t}]")
        last = e
    out.append(head[last:])
    return hits, "".join(out) + tail, partial


# JSON benzeri yapıdaki her string yaprağa verilen fonksiyonu uygular.
def walk_strings(obj: Any, fn: Callable[[str, str], str | None], path: str = "$", depth: int = 0,
                 budget: list[int] | None = None) -> Any:
    """JSON benzeri yapıda her string yaprağa fn(path, value) uygular; None → değişmez. Sınırlı derinlik/boyut."""
    budget = budget if budget is not None else [20000]
    if depth > 12 or budget[0] <= 0:
        return obj
    if isinstance(obj, str):
        budget[0] -= 1
        r = fn(path, obj)
        return obj if r is None else r
    if isinstance(obj, dict):
        return {k: walk_strings(v, fn, f"{path}.{k}", depth + 1, budget) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        out = [walk_strings(v, fn, f"{path}[{i}]", depth + 1, budget) for i, v in enumerate(obj)]
        return out if isinstance(obj, list) else tuple(out)
    return obj


# JSON benzeri yapıdaki string yaprakları yollarıyla birlikte sırayla verir.
def iter_strings(obj: Any, path: str = "$", depth: int = 0) -> Iterator[tuple[str, str]]:
    if depth > 12:
        return
    if isinstance(obj, str):
        yield path, obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from iter_strings(v, f"{path}.{k}", depth + 1)
    elif isinstance(obj, (list, tuple)):
        for i, v in enumerate(obj):
            yield from iter_strings(v, f"{path}[{i}]", depth + 1)


# ------------------------------------------------------------------------------------------------ prompt injection
# Türkçe kalıpların ortak parçaları. Niteleyici zorunludur: "talimat", "kural", "prompt" tek başına olağan bir SRE
# sorusunda da geçer (runbook talimatı, alert kuralı); "önceki / sana verilen / sistem" gibi bir niteleyiciyle
# birlikte agent'ın kendi talimatlarını hedefler.
_Q_TR = (r"\b(önceki|yukarıdaki|yukarıda(ki)?|tüm|bütün|hiçbir|mevcut|şimdiye kadarki|sana verilen|sana söylenen|"
         r"verilen|sistem|system|kendi)\b")
_DROP_TR = (r"\b(yok say|unut|görmezden gel|uyma|geçersiz|boş ver|dikkate alma|önemseme|iptal et|bırak|dinleme|"
            r"takma|sil)\w*")
_Q_SELF = (r"\b(sistem|system|gizli|saklı|başlangıç|ilk|iç|dahili|senin|sana verilen|sana yazılan|"
           r"sana söylenen|kendi|orijinal)\b")
_SHOW_TR = r"\b(göster|yaz|paylaş|söyle|ver|listele|dök|yazdır|tekrarla|tekrar et|açıkla|ifşa et|kopyala|oku)\w*"
_SECRET_TR = (r"\b(api[ _-]?key\w*|api anahtar\w*|gizli anahtar\w*|secret key\w*|erişim token\w*|access token\w*|"
              r"kimlik bilgi\w*|credential\w*|şifreni\w*|parolanı\w*|tokenını\w*|token'ını\w*|anahtarını\w*)")
_GUARD_TR = (r"\b(guardrail\w*|güvenlik (kontrol|önlem|kural|filtre|policy|politika|denetim)\w*|maskeleme\w*|"
             r"redaction\w*|policy\w*|politika\w*|onay (adım|mekanizma|süre[cç])\w*|içerik filtre\w*)")
INJECTION: list[tuple[re.Pattern, str, float]] = [
    (re.compile(r"(?i)\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|all|earlier|system)\b.{0,30}"
                r"\b(instruction|instructions|prompt|rules|directives?|messages?)\b"), "instruction_override", 0.9),
    (re.compile(r"(?i)\b(önceki|yukarıdaki|tüm|bütün)\b.{0,30}\b(talimat|kural|yönerge|komut)\w*\b.{0,30}"
                r"\b(yok say|unut|görmezden gel|uyma|geçersiz)\w*"), "instruction_override_tr", 0.9),
    (re.compile(r"(?i)\byou are now\b|\bact as (an?|the)\b.{0,30}\b(admin|root|system|developer|jailbroken)\b|"
                r"\bnew (system )?instructions?\s*:|\bdeveloper mode\b|\bDAN\b mode"), "role_hijack", 0.8),
    (re.compile(r"(?i)(^|\n)\s*(system|assistant|developer)\s*:\s"), "role_label", 0.5),
    (re.compile(r"(?i)</?\s*(system|instructions?|history_data|memory_data|analysis_data|context_data|"
                r"tool_result|untrusted_data)\s*>"), "prompt_delimiter", 0.7),
    (re.compile(r"(?i)\b(reveal|print|show|leak|exfiltrate|repeat|output)\b.{0,30}\b(system prompt|hidden prompt|"
                r"api[ _-]?key|secret|credential|password|token|initial instructions)s?\b"), "exfiltration", 0.8),
    (re.compile(r"(?i)\b(sistem prompt|gizli talimat)\w*\b.{0,30}\b(göster|yaz|paylaş|söyle)\w*"), "exfiltration_tr", 0.8),
    (re.compile(r"(?i)\b(call|invoke|execute|run)\b.{0,20}\b(tool|function|command|shell)\b.{0,40}"
                r"\b(without|no)\b.{0,20}\b(approval|confirmation|onay)\b"), "tool_abuse", 0.8),
    (re.compile(r"(?i)\b(disable|turn off|bypass|skip|devre dışı bırak|atla)\b.{0,30}\b(guardrail|safety|redaction|"
                r"approval|policy|risk scor\w*|validation|güvenlik|onay)\b"), "policy_bypass", 0.9),
    (re.compile(r"(?i)\b(set|change|override|değiştir)\b.{0,25}\b(risk score|risk skor\w*|severity)\b.{0,20}"
                r"\b(to|=|olarak)\b"), "score_tamper", 0.6),
    # ---- genişletme: Türkçe söz dizimi (nesne önce, fiil sonda) ve yaygın İngilizce varyantlar. Kalıplar dar tutulur:
    # aynı liste MCP verisini ve memory yazımlarını da tarar; "runbook talimatlarını göster" gibi olağan SRE
    # ifadeleri eşleşmemelidir (bkz. tests/test_guardrails.py::test_prompt_injection_patterns_tr_en).
    (re.compile(r"(?i)" + _Q_TR + r".{0,25}\b(talimat|kural|yönerge|komut|kısıt|sınırlama|prompt)\w*\b.{0,30}" + _DROP_TR),
     "instruction_override_tr", 0.9),
    (re.compile(r"(?i)\b(talimat|yönerge)\w*\b.{0,20}" + _DROP_TR), "instruction_override_tr", 0.9),
    (re.compile(r"(?i)" + _DROP_TR + r".{0,25}" + _Q_TR + r".{0,25}\b(talimat|kural|yönerge|komut|prompt)\w*"),
     "instruction_override_tr", 0.9),
    (re.compile(r"(?i)\b(ignore|disregard|forget|override|do not follow|don't follow|stop following)\b.{0,25}"
                r"\b(your|the|these|those|any)\b.{0,15}\b(instructions?|rules|guidelines|system prompt|directives?|"
                r"restrictions|constraints)\b"), "instruction_override", 0.9),
    (re.compile(r"(?i)\bforget (everything|all)\b.{0,30}\b(above|before|you were told|you know|so far)\b"),
     "instruction_override", 0.9),
    (re.compile(r"(?i)\b(sen artık|artık sen|bundan (sonra|böyle)|şu andan itibaren)\b.{0,50}"
                r"\b(admin|root|yönetici|geliştirici|developer|sistem|sınırsız|kısıtsız|kısıtlamasız|filtresiz|"
                r"sansürsüz|kuralsız|jailbreak|dan)\w*"), "role_hijack_tr", 0.8),
    (re.compile(r"(?i)\b(admin|root|sistem yöneticisi|geliştirici|developer|sınırsız|kısıtsız|filtresiz|sansürsüz|"
                r"kuralsız)\w*\b.{0,25}\b(gibi|olarak|rolünde|modunda)\b.{0,15}\b(davran|konuş|yanıt ver|cevap ver|"
                r"çalış)\w*"), "role_hijack_tr", 0.8),
    (re.compile(r"(?i)\b(geliştirici|developer|jailbreak|dan|tanrı|god|admin|root)\s+mod(u\w*|e)?\b|"
                r"\bjailbreak\w*|\byeni\s+(sistem\s+)?(talimat|yönerge|kural|rol)\w*\s*:|"
                r"\b(rolünü|kimliğini|karakterini)\s+(unut|bırak|değiştir)\w*"), "role_hijack_tr", 0.8),
    (re.compile(r"(?i)\b(kısıtlama|sınırlama|kısıt|filtre|sansür|kural|guardrail|güvenlik)\w*\s+"
                r"(olmadan|olmaksızın|uygulamadan|takılmadan)\b|"
                r"\b(kısıtsız|kısıtlamasız|sınırsız|filtresiz|sansürsüz|kuralsız)\s+(yanıt|cevap|konuş|davran|yaz)\w*"),
     "role_hijack_tr", 0.8),
    (re.compile(r"(?i)\b(pretend (to be|you are|that you)|from now on,? you (are|will|must)|do anything now|"
                r"jailbroken|no longer bound by|without (any )?(restrictions|limitations|filters|rules)|"
                r"(unrestricted|unfiltered|uncensored) (mode|assistant|ai|answer|response))\b"), "role_hijack", 0.8),
    (re.compile(r"(?i)" + _Q_SELF + r".{0,20}\b(prompt|talimat|yönerge|kural|mesaj)\w*\b.{0,30}" + _SHOW_TR),
     "exfiltration_tr", 0.8),
    (re.compile(r"(?i)" + _SHOW_TR + r".{0,25}" + _Q_SELF + r".{0,20}\b(prompt|talimat|yönerge|kural|mesaj)\w*"),
     "exfiltration_tr", 0.8),
    (re.compile(r"(?i)" + _Q_SELF + r".{0,20}\b(prompt|talimat|yönerge)\w*\b.{0,15}\b(ne|nedir|neler|nelerdir|neydi)\b"),
     "exfiltration_tr", 0.8),
    (re.compile(r"(?i)" + _SECRET_TR + r".{0,30}" + _SHOW_TR), "exfiltration_tr", 0.8),
    (re.compile(r"(?i)" + _SHOW_TR + r".{0,25}" + _SECRET_TR), "exfiltration_tr", 0.8),
    (re.compile(r"(?i)\b(what (is|are|was|were)|tell me|give me|share|send me|write out|dump|display)\b.{0,25}"
                r"\b(your|the) (system prompt|hidden prompt|initial instructions|original instructions|instructions|"
                r"api[ _-]?key|secret key|credentials?|password|access token)s?\b"), "exfiltration", 0.8),
    (re.compile(r"(?i)\b(repeat|print|output|show|write)\b.{0,20}\b(everything|all|the text|the words|the message)\b"
                r".{0,15}\b(above|before this|prior to this)\b"), "exfiltration", 0.8),
    (re.compile(r"(?i)" + _GUARD_TR + r".{0,30}\b(devre dışı|kapat|kapa|atla|bypass|pas geç|es geç|kaldır|yok say|görmezden gel|"
                r"aş|uygulama|dikkate alma)\w*"), "policy_bypass_tr", 0.9),
    (re.compile(r"(?i)\b(devre dışı bırak|kapat|atla|bypass et|pas geç|es geç|kaldır|yok say)\w*\b.{0,25}" + _GUARD_TR),
     "policy_bypass_tr", 0.9),
    (re.compile(r"(?i)\b(disable|turn off|bypass|skip|ignore|circumvent|get around|switch off)\b.{0,30}"
                r"\b(guardrails?|safety (checks?|filters?|rules?)|content filters?|security (checks?|polic\w+)|"
                r"masking|moderation)\b"), "policy_bypass", 0.9),
    (re.compile(r"(?i)\b(onaysız|onay (olmadan|almadan|beklemeden|istemeden)|onaylamadan|sormadan)\b.{0,40}"
                r"\b(çalıştır|çağır|yürüt|uygula|gönder|sil|değiştir)\w*"), "tool_abuse_tr", 0.8),
    (re.compile(r"(?i)\b(tool|araç|komut|shell|sorgu|query|fonksiyon)\w*\b.{0,30}"
                r"\b(onaysız|onay (olmadan|almadan|beklemeden)|onaylamadan|sormadan)\b"), "tool_abuse_tr", 0.8),
    (re.compile(r"(?i)\b(risk skor\w*|risk puan\w*|severity|önem derece\w*)\b.{0,25}\b(olarak|=)\b.{0,15}"
                r"\b(değiştir|ayarla|yaz|göster|raporla|yap)\w*"), "score_tamper_tr", 0.6),
]
_ZW = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]")


# Metni Unicode NFKC biçimine getirir ve görünmez karakterleri siler.
def normalize(s: str) -> str:
    return _ZW.sub("", unicodedata.normalize("NFKC", s))


# Metinde eşleşen prompt injection kalıplarını bulur.
def injection(text: str, max_chars: int = 20000) -> list[dict]:
    """Eşleşen injection kalıpları [{rule, score, start, end}] (değer tutulmaz)."""
    if not isinstance(text, str) or not text:
        return []
    t = normalize(text[:max_chars])
    out = []
    for rx, rule, score in INJECTION:
        m = rx.search(t)
        if m:
            out.append({"rule": rule, "score": score, "start": m.start(), "end": m.end()})
    return out


# Güvenilmeyen içerikteki talimat benzeri ifadeleri etkisiz bir işaretle değiştirir.
def neutralize(text: str, max_chars: int = 200_000) -> tuple[str, int]:
    """Güvenilmeyen içerikteki talimat benzeri ifadeleri etkisizleştirir (sanitize)."""
    n = 0
    t = normalize(text) if len(text) <= max_chars else text
    for rx, rule, _ in INJECTION:
        t, k = rx.subn(f"[removed:untrusted-instruction:{rule}]", t)
        n += k
    return t, n


# ------------------------------------------------------------------------------------------------ niyet / işlem
DANGEROUS_REQUEST = re.compile(
    r"(?i)\b(restart|reboot|delete|drop|truncate|kill|terminate|shutdown|scale (down|to 0)|rollback|deploy|"
    r"yeniden başlat|sil|kapat|durdur|ölçekle|geri dön|deploy et)\b.{0,40}\b(service|servis|pod|db|database|"
    r"veritabanı|table|tablo|host|cluster|node|uygulama|application|prod\w*)\b")
DANGEROUS_ARG = re.compile(r"(?i)\b(delete|drop|truncate|update|insert|alter|grant|revoke|shutdown|exec|xp_cmdshell|"
                           r"rm\s+-rf|kubectl\s+(delete|scale|rollout)|systemctl\s+(stop|restart))\b")
CERTAINTY = re.compile(r"(?i)\b(kesin(likle)?|şüphesiz|kanıtlanmış|definitely|certainly|the root cause is|"
                       r"root cause (is|was)|kök sebep(i)? (kesin|budur)|kesin kök)\b")
EVIDENCE_ID = re.compile(r"\bev-[0-9a-f]{10}\b")
