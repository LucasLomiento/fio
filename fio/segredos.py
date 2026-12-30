"""Senhas e chaves não saem deste computador: o valor vira [escondido] antes de o texto ir para o Claude.

Um filtro previsível, sempre ligado, por onde passa tudo o que vai para o modelo (claude._run). Fica o nome
(DATABASE_URL, "a senha do banco"), que é do que a tarefa precisa; sai só o valor. O que ele pega:
  - NOME_EM_MAIUSCULAS=valor, como num .env;
  - "a senha é X", "password: X", "la contraseña es X" (e pwd, passcode…), nas três línguas;
  - campos de configuração (client_secret, api_key, token…) e endereços com senha dentro;
  - chaves de formato conhecido (Stripe, GitHub, AWS, Slack, Google…), JWT e chave privada;
  - a mensagem que é só uma palavra com cara de senha (letra, número e símbolo ou maiúscula misturada).
Senha solta no meio de uma frase, sem nada que a anuncie, não tem como reconhecer.
"""
from __future__ import annotations

import re

from . import idioma

_MARCAS = {"pt": "[escondido]", "en": "[hidden]", "es": "[oculto]"}
_JA = r"\[(?:escondido|hidden|oculto)(?: \d+)?\]"
_FORA = r"(?![\s⏎\"'`“]*" + _JA + r")"                # já escondido: passar de novo não muda nada
_FMT = r"[*_~`\"']*"                                 # negrito, código e aspas em volta do nome
_QUEBRA = r"(?:[ \t]|\n|⏎)*"
# entre aspas ou crases, o valor inteiro; senão, até o espaço (a pontuação do fim da frase fica)
_VALOR = (r"(?P<v>\"[^\"\n⏎]+\"|“[^”\n⏎]+”|'[^'\n⏎]+'|```[^`]+```|`[^`\n⏎]+`"
          r"|[a-z]{4}(?: [a-z]{4}){3}(?![\w])"      # senha de app do Google: "abcd efgh ijkl mnop"
          r"|[^\s⏎\"'`“”]+)")

_CONHECIDAS = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----(?:[\s\S]{0,12000}?-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----"
    r"|(?:[\s⏎]*[A-Za-z0-9+/=]{16,})*)"
    r"|(?<![A-Za-z0-9])(?:"
    r"(?:sk|pk|rk)[-_][-_A-Za-z0-9]{14,}"            # Stripe, OpenAI, Anthropic…
    r"|whsec_[A-Za-z0-9+/=]{14,}"
    r"|(?:gh[opsur]|github_pat|glpat|npm|pypi|sbp|sb_secret|sb_publishable|hf|gsk|r8|xai|tvly|figd|shp(?:at|ca|pa|ss)"
    r"|lin_api|ntn|secret|dop_v1|doo_v1|dckr_pat|sntrys|phx|phc|re|vcp|cfut|cfat)[-_][-_A-Za-z0-9]{16,}"
    r"|xox[a-z]-[-A-Za-z0-9]{10,}|xapp-[-A-Za-z0-9]{10,}"
    r"|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[-_A-Za-z0-9]{30,}|ya29\.[-_A-Za-z0-9]{16,}|GOCSPX-[-_A-Za-z0-9]{16,}"
    r"|SG\.[-_A-Za-z0-9]{16,}\.[-_A-Za-z0-9]{16,}|AGE-SECRET-KEY-[A-Z0-9]{20,}"
    r"|eyJ[-_A-Za-z0-9]{8,}\.[-_A-Za-z0-9]{8,}(?:\.[-_A-Za-z0-9]*)?"
    r")")
_WEBHOOK = re.compile(r"((?:hooks\.slack\.com/(?:services|workflows|triggers)|discord(?:app)?\.com/api/webhooks)/)[^\s⏎>|\"'`)]+")
_URL_SENHA = re.compile(r"(\b[a-z][a-z0-9+.-]{1,20}://[^\s⏎/:@\"'`]*:)" + _FORA + r"[^\s⏎/\"'`]+(@)", re.I)
_URL_PARAM = re.compile(r"([?&](?:[a-z_-]*(?:token|secret|password|passwd|signature|api[_-]?key|access[_-]?key)|key|sig|pwd)=)"
                        r"" + _FORA + r"[^\s⏎&#>|\"'`)]+", re.I)
_CABECALHO = re.compile(r"\b((?:Bearer|Basic)\s+)" + _FORA + r"(?=[^\s⏎]*[\d=])[-._~+/=A-Za-z0-9]{12,}")
_OPCAO = re.compile(r"(?<![\w-])(--?(?:password|passwd|pwd|pass|token|secret|api-key)(?:=|[ \t]+))(?!-)" + _FORA + r"" + _VALOR, re.I)

# NOME=valor de um .env: tudo em maiúsculas, com 3 letras ou mais ("A=1" de uma conta não é)
_NOME = r"(?<![\w$./-])(?:export[ \t]+)?[A-Z][A-Z0-9_]{2,}"
_ENV = re.compile(r"(" + _NOME + r"[ \t]*=[ \t]*)(?!=|>)" + _FORA + r"" + _VALOR)
# linhas seguidas assim são um .env colado: some a linha toda depois do "=" (valor com espaço, sem aspas)
_ENV_LINHA = re.compile(r"^([^\S\n]*(?:```)?[^\S\n]*(?:export[ \t]+)?[A-Za-z_][A-Za-z0-9_.]*[ \t]*=[ \t]*)(?!" + _JA + r"[ \t]*(?:```)?[ \t]*$)(\S.*)$")
_ENV_NOME = re.compile(r"^[^\S\n]*(?:```)?[^\S\n]*(?:export[ \t]+)?[A-Z][A-Z0-9_]{2,}[ \t]*=")

# client_secret: x · "apiKey": "x" · db_password=x. Nome de senha esconde sempre; de chave ou token, só valor com cara
_CAMPO_SENHA = re.compile(r"((?<![\w-])[\w.-]*(?:password|passwd|passphrase|senha|contrase(?:ñ|n)a|secret)[\w-]*[\"']?[ \t]*[=:][ \t]*)"
                          r"(?!=|//)" + _FORA + r"" + _VALOR, re.I)
_CAMPO_CHAVE = re.compile(r"((?<![\w-])[\w.-]*(?:token|api[_ -]?key|access[_ -]?key|private[_ -]?key|auth[_ -]?key|credential|webhook)s?[\"']?"
                          r"[ \t]*(?:[=:]|\bé\b|\bis\b|\bes\b)[ \t]*)(?!=|//)" + _FORA + r"" + _VALOR, re.I)
_CHAVE_FRASE = re.compile(r"(\b(?:chave|c[óo]digo|clave|key|llave)\b(?:[ \t]+[^\s⏎:,.;=?!]+){0,4}?[ \t]*" + _FMT
                          + r"(?::|=|\b(?:é|eh|is|es)\b)" + _QUEBRA + _FMT + r")" + _FORA + r"" + _VALOR, re.I)

# "a senha é X", "password: X", "la contraseña es X". Com palavras no meio ("a senha do banco é X") também
_S = r"(?:senha|password|passwd|passcode|passphrase|pwd|contrase(?:ñ|n)a)s?"
_SEP = r"(?:[:=]|\b(?:é|eh|e'|ficou|virou|agora é|is|es|será|sera)\b" + _FMT + r":?)"
_ARTIGO = r"(?:(?:a|o|essa|esta|the|this|la|el|esa|aqui|here|aquí)\b[ \t]*:?" + _QUEBRA + r"){0,2}"
_FRASE = re.compile(r"(?P<antes>\b" + _S + r"\b(?P<meio>(?:[ \t]+[^\s⏎:,.;=?!]+){0,6}?)[ \t]*" + _FMT + r"[ \t]*(?P<sep>" + _SEP + r")"
                    + _QUEBRA + r"[*_~]*" + _QUEBRA + _ARTIGO + r")" + _FORA + r"" + _VALOR, re.I)
# "troquei a senha do wifi, agora é batata42": mais longe, só o que tem letra e número
_LONGE = re.compile(r"(\b" + _S + r"\b[^\n⏎]{1,60}?(?:[:=]|\b(?:é|is|es)\b)[ \t]*" + _FMT + r")" + _FORA + _VALOR, re.I)
_PAR = re.compile(r"(\b(?:usu[áa]rio|user(?:name)?|login|e-?mail|usr)\b[ \t]*(?:e|y|and|&|/|\+)[ \t]*(?:a[ \t]+|la[ \t]+)?(?:"
                  + _S + r"|pass)\b[^\n⏎:=]{0,40}[:=]" + _QUEBRA + r")" + _FORA + r"([^\n⏎]+)", re.I)
# o que vem depois de "a senha é" sem ser a senha
_NAO_SENHA = re.compile(
    r"(?:a|o|the|this|la|el|ess[ae]|est[ae]|aqui|here|aquí|pront[ao]|broken|failing|obrigat[óo]ri[ao]|necess[áa]ri[ao]|opcional|fraca|forte|errad[ao]|incorret[ao]|inv[áa]lid[ao]|v[áa]lid[ao]|cert[ao]|mesm[ao]|igual|nov[ao]"
    r"|antig[ao]|diferente|compartilhada|tempor[áa]ria|pessoal|secreta|segura|muito|bem|s[óo]|que|quem|qual|pra|para|por|de|do|da|em|no|na|com"
    r"|n[ãa]o|um|uma|sua|minha|dele|dela|gerad[ao]|trocad[ao]|enviad[ao]|resetad[ao]"
    r"|required|optional|wrong|incorrect|invalid|valid|weak|strong|same|new|old|not|in|on|at|for|to|from|too|being|set|reset|changed|shared|"
    r"temporary|expired|needed|correct|different|now|still|only|an|your|my|stored|saved|sent|"
    r"obligatoria|necesaria|incorrecta|v[áa]lida|d[ée]bil|fuerte|misma|nueva|vieja|diferente|muy|una?|del?|en|con|tu|mi|no|"
    r"redefinid[ao]|vencid[ao]|expirad[ao])[.,;:!?)]*", re.I)

# "redefinir senha: tela nova" e "password reset is broken" falam da senha, sem dizer qual é
_ACAO = re.compile(r"\b(?:redefini\w*|troca\w*|reset\w*|cria\w*|atualiza\w*|muda\w*|recupera\w*|esqueci\w*|tela|campo|p[áa]gina|bot[ãa]o|change|update"
                   r"|create|forgot|recover\w*|screen|page|field|policy|manager|rotation|rotate|cambia\w*|crea\w*|actualiza\w*|olvid\w*|pantalla)\b", re.I)
_SO_PALAVRA = re.compile(r"^(?P<antes>(?:#\d+ )?(?:↳ | {2}↳ )?(?:\[[^\]\n]{6,30}\] [^:\n]{1,80}: (?:\([a-zê]+\) )?)?)(?P<v>\S{8,64})$")
_ARQUIVO = re.compile(r"\.[a-z][a-z0-9]{1,4}$", re.I)


def marca() -> str:
    return _MARCAS.get(idioma.atual(), _MARCAS["pt"])


def _cara_de_chave(v: str) -> bool:
    """8 caracteres ou mais, com letra e número ("a1b2c3d4…"): "obrigatório" e "expirado" não são."""
    v = v.strip("\"'`“”.,;:)")
    return len(v) >= 8 and bool(re.search(r"\d", v)) and bool(re.search(r"[A-Za-z]", v)) and "://" not in v


def _letra_e_numero(v: str) -> bool:
    """Não vale endereço, e-mail, caminho, arquivo, versão, hora, código de tarefa (ABC-123) nem menção."""
    v = v.strip(".,;:!?)")
    if not (re.search(r"\d", v) and re.search(r"[A-Za-z]", v)):
        return False
    if re.search(r"://|^www\.|^[#@<:/~]|/|^\w[\w.+-]*@[\w-]+\.\w", v) or _ARQUIVO.search(v) or re.fullmatch(r"[A-Z][A-Z0-9]*-\d+", v):
        return False
    if re.fullmatch(r"v?\d+(?:[.:/-]\w+)*[.!?]*", v) or re.fullmatch(r"[\w-]+\.[a-z]{2,}", v, re.I):
        return False
    return len(v) >= 6


def _cara_de_senha(v: str) -> bool:
    """Uma palavra sozinha que parece senha: letra e número, com símbolo ou maiúscula e minúscula misturadas."""
    if not _letra_e_numero(v):
        return False
    return bool(re.search(r"[!@#$%^&*+=?]", v) or (re.search(r"[a-z]", v) and re.search(r"[A-Z]", v)))


def esconder(texto: str, guarda: list | None = None) -> str:
    """O texto com os valores secretos trocados por [escondido]. guarda: recebe os valores, e cada marca ganha o
    número dele ([escondido 1]), para devolver() pôr de volta aqui no computador."""
    if not isinstance(texto, str) or not texto:
        return texto
    m0 = marca()

    def troca(valor: str) -> str:
        if guarda is None:
            return m0
        guarda.append(valor)
        return f"{m0[:-1]} {len(guarda)}]"

    def valor(m, v: str) -> str:
        """Só o segredo: aspas, crases e a pontuação do fim da frase continuam onde estavam."""
        for abre, fecha in (("```", "```"), ('"', '"'), ("“", "”"), ("'", "'"), ("`", "`")):
            if v.startswith(abre) and v.endswith(fecha) and len(v) > len(abre) + len(fecha):
                return abre + troca(v[len(abre):-len(fecha)]) + fecha
        s = v.rstrip(".,;)}")
        return troca(s) + v[len(s):] if s else v

    def simples(m):
        return m[1] + valor(m, m["v"])

    def com_cara(m):
        return m[1] + valor(m, m["v"]) if _cara_de_chave(m["v"]) else m[0]

    def frase(m):
        v = m["v"]
        if _NAO_SENHA.fullmatch(v) or v.startswith("[") or not re.search(r"\w", v):
            return m[0]
        # a palavra comum só não é a senha quando a frase é sobre mexer nela ("trocar a senha do cliente: falar com a Ana")
        comeco = re.split(r"[\n⏎]", texto_de[0][:m.start()])[-1]
        if (re.fullmatch(r"[^\W\d_]+[.,;:!?)]*", v) and _ACAO.search(comeco[-40:] + m["meio"])
                and (m["sep"][0] not in ":=" or re.match(r"[ \t]+[^\s⏎]", texto_de[0][m.end():]))):
            return m[0]
        return m["antes"] + valor(m, v)

    t = _CONHECIDAS.sub(lambda m: troca(m[0]), texto)
    t = _WEBHOOK.sub(lambda m: m[1] + troca(m[0][len(m[1]):]), t)
    t = _URL_SENHA.sub(lambda m: m[1] + troca(m[0][len(m[1]):-1]) + m[2], t)

    # um .env colado (duas linhas NOME=… seguidas, com \n ou com o ⏎ do caderno): a linha toda
    partes = re.split(r"(\n| ?⏎ ?)", t)
    linhas = partes[::2]
    nomes = [bool(_ENV_NOME.match(re.sub(r"^.*?\] [^:\n]{1,80}: (?=\S+=)", "", x))) for x in linhas]
    for i, x in enumerate(linhas):
        if nomes[i] and ((i and nomes[i - 1]) or (i + 1 < len(nomes) and nomes[i + 1])):
            antes = re.match(r"^(?:.*?\] [^:\n]{1,80}: (?=\S+=))?", x)[0]
            m = _ENV_LINHA.match(x[len(antes):])
            if m:
                fim = re.search(r"[ \t]*(?:```)?[ \t]*$", m[2])[0]
                partes[i * 2] = antes + m[1] + troca(m[2][:len(m[2]) - len(fim)] if fim else m[2]) + fim
    t = "".join(partes)

    t = _ENV.sub(simples, t)
    t = _URL_PARAM.sub(lambda m: m[1] + troca(m[0][len(m[1]):]), t)
    t = _CABECALHO.sub(lambda m: m[1] + troca(m[0][len(m[1]):]), t)
    t = _OPCAO.sub(simples, t)
    t = _PAR.sub(lambda m: m[1] + troca(m[2]), t)
    t = _CAMPO_CHAVE.sub(com_cara, t)
    texto_de = [t]
    t = _FRASE.sub(frase, t)
    t = _LONGE.sub(lambda m: m[1] + valor(m, m["v"]) if _letra_e_numero(m["v"]) else m[0], t)
    t = _CAMPO_SENHA.sub(lambda m: m[0] if _NAO_SENHA.fullmatch(m["v"]) or re.match(r"(?:" + _S + r")\b", m[1], re.I) else simples(m), t)
    t = _CHAVE_FRASE.sub(com_cara, t)
    if re.search(r"\d", t):
        t = "\n".join(_SO_PALAVRA.sub(lambda m: m["antes"] + troca(m["v"]) if _cara_de_senha(m["v"]) else m[0], x)
                      for x in t.split("\n"))
    return t


def devolver(texto: str, guarda: list) -> str:
    """Põe de volta, aqui no computador, os valores que esconder(…, guarda) tirou do texto que é da própria pessoa."""
    def volta(m):
        i = int(m[1]) - 1
        return guarda[i] if 0 <= i < len(guarda) else m[0]
    for _ in range(4):   # um valor pode ter outro dentro (o endereço com a senha, na variável)
        novo = re.sub(r"\[(?:escondido|hidden|oculto) (\d+)\]", volta, texto)
        if novo == texto:
            break
        texto = novo
    return texto
