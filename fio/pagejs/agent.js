/* Fio — roda DENTRO da página do Slack (injetado pela porta de depuração).
 *
 * Não altera nenhum arquivo do Slack: é código vivo na aba, igual ao que um
 * atalho de teclado do próprio Slack faria. Faz cinco coisas:
 *   1. Põe um botão discreto "Acompanhar com o Claude" ao passar o mouse numa
 *      mensagem (e tenta entrar no menu de botão direito do Slack).
 *   2. Expõe window.__FIO para o Fio ler as conversas acompanhadas, pela mesma
 *      sessão autenticada que você já usa (o token fica NA PÁGINA; só o texto
 *      das mensagens vai para o app).
 *   3. Mantém uma fila de "acompanhar isto" que o app esvazia.
 *   4. Mostra na barra do topo quantas mensagens esperam você e o que é para
 *      hoje (o app conta e manda pronto; ver "o placar").
 *   5. Põe o botão Fio na barra da esquerda, que abre a tela do Fio no lugar
 *      das conversas (o app escreve nela; ver "a tela do Fio").
 *
 * Conferido no Slack real (4.53, dez/2026): cada mensagem é um
 * [data-qa=message_container] com data-msg-ts e data-msg-channel-id; a API
 * responde em app.slack.com/api (o domínio do time recusa por CORS); boa parte
 * das conversas acontece em threads (conversations.replies).
 *
 * Tudo com try/catch: se o Slack mudar um seletor, o resto continua.
 */
(function () {
  const V = "dev"; // a ponte troca pelo hash deste arquivo: cada mudança aqui é uma versão nova
  // o que aparece dentro do Slack; a ponte põe aqui a tradução quando o idioma do Fio não é o português
  const TXT = { seguir: "Acompanhar com o Claude", seguindo: "Acompanhando esta conversa com o Claude", semId: "Não consegui identificar esta conversa", semTela: "O Fio não respondeu. Clique de novo no botão Fio." };
  if (window.name === "fio-tela") return; // a ponte o põe em todo quadro novo: na tela do próprio Fio, não
  if (window.__FIO && window.__FIO.v === V) return;

  const origin = location.origin.endsWith("/") ? location.origin : location.origin + "/";
  const MSG_SEL = "[data-qa='message_container'], .c-message_kit__message, .c-message";
  const ID_RE = /^[CDG][A-Z0-9]{6,}$/;
  const userCache = {};   // id -> nome
  const avatarCache = {}; // id -> url da foto (48 px)
  const apelidoCache = {}; // apelido do Slack ("ana", o que vai no nome de um grupo) -> nome
  const chanCache = {};
  const pending = []; // pedidos de acompanhar vindos do clique
  let meCache = null, meApelido = null;

  // tidPreferido: ao reler (token recusado), o espaço que estava sendo seguido, enquanto ele estiver lá; o espaço
  // aberto no Slack agora pode ser outro, e trocar de espaço calado mudaria de quem são as pendências
  function readConfig(tidPreferido) {
    try {
      const cfg = JSON.parse(localStorage.getItem("localConfig_v2") || "{}");
      const teams = cfg.teams || {};
      let tid = tidPreferido && teams[tidPreferido] ? tidPreferido : cfg.lastActiveTeamId;
      if (!tid || !teams[tid]) tid = Object.keys(teams)[0];
      const t = teams[tid] || {};
      return { teamId: tid, userId: t.user_id, token: t.token, teamName: t.name, origin,
               teamUrl: t.url || origin };
    } catch (e) {
      return { origin, error: String(e) };
    }
  }

  // a sessão: quando o Slack respondeu bem pela última vez (ms) e se recusou o token (saiu da conta, venceu)
  const SEM_LOGIN = new Set(["invalid_auth", "not_authed", "token_revoked", "token_expired"]);
  let ultimoOk = 0, erroLogin = null; // erroLogin = {erro, token, t}: o token fica aqui dentro, nunca sai

  function me() {
    // sem token, ou o token foi recusado: relê a configuração (entrou de novo sem recarregar a página)
    if (!meCache || !meCache.token || erroLogin) meCache = readConfig(meCache && meCache.teamId);
    if (erroLogin && meCache.token !== erroLogin.token) erroLogin = null;
    if (erroLogin && Date.now() - erroLogin.t > 60000) {
      // o mesmo token: confere de novo, uma vez por minuto (uma recusa isolada não deixa o Fio parado)
      erroLogin.t = Date.now();
      api("auth.test", {}).catch(() => {});
    }
    // nunca devolver o token para fora da página
    const { token, ...safe } = meCache;
    safe.hasToken = !!token;
    safe.ultimoOk = ultimoOk;
    if (erroLogin) safe.erroLogin = erroLogin.erro;
    return safe;
  }

  // Uma publicação exige outro clique para tentar de novo, mesmo após um limite de chamadas.
  const PODE_REPETIR = new Set([
    "auth.test", "chat.scheduledMessages.list", "client.counts", "client.userBoot", "conversations.history",
    "conversations.info", "conversations.mark", "conversations.replies", "emoji.list", "search.messages",
    "usergroups.list", "users.channelSections.list", "users.conversations", "users.getPresence", "users.info", "users.list",
  ]);
  async function api(method, params, tentativa) {
    const cfg = meCache || (meCache = readConfig());
    const body = new URLSearchParams();
    if (cfg.token) body.set("token", cfg.token);
    for (const k in params) if (params[k] != null) body.set(k, params[k]);
    const r = await fetch(origin + "api/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
      body: body.toString(),
      credentials: "include",
    });
    let j;
    try { j = await r.json(); } catch (e) { j = { ok: false, error: "http_" + r.status }; }
    if (PODE_REPETIR.has(method) && (r.status === 429 || j.error === "ratelimited") && (tentativa || 0) < 2) {
      const espera = Math.min(15, parseFloat(r.headers.get("Retry-After") || "3") || 3);
      await new Promise((ok) => setTimeout(ok, espera * 1000));
      return api(method, params, (tentativa || 0) + 1);
    }
    if (j.ok) {
      ultimoOk = Date.now();
      if (erroLogin && erroLogin.token === cfg.token) erroLogin = null;
    } else if (SEM_LOGIN.has(j.error) && cfg.token) erroLogin = { erro: j.error, token: cfg.token, t: Date.now() };
    return j;
  }

  // pessoa apagada ou de fora: o id fica como nome. Rede ou limite de chamadas: tenta de novo em 1 min
  const SEM_PESSOA = new Set(["user_not_found", "user_not_visible", "users_not_found", "account_inactive"]);
  const falhou = {}; // id -> quando o users.info falhou
  // id -> é o robô de um app ou do sistema: a direta dele fica fora de "Mensagens diretas". O agente de IA fica dentro.
  const ehApp = {};
  function robo(u) {
    return u.is_bot ? !u.agent_status || u.agent_status === "not_an_agent" : u.id === "USLACKBOT" || !!(u.profile || {}).always_active;
  }
  function apelido(id, u) {
    const cfg = meCache || (meCache = readConfig());
    if (u) ehApp[id] = robo(u);
    if (!u || !u.name) return;
    apelidoCache[u.name] = userCache[id];
    if (id === cfg.userId) meApelido = u.name;
  }
  async function resolveUsers(ids) {
    const miss = [...new Set(ids.filter((id) => id && !userCache[id] && !(Date.now() - (falhou[id] || 0) < 60000)))];
    for (const id of miss) {
      try {
        const r = await api("users.info", { user: id });
        if (r.ok && r.user) {
          const pr = r.user.profile || {};
          userCache[id] = r.user.real_name || pr.real_name || pr.display_name || r.user.name || id;
          avatarCache[id] = pr.image_72 || pr.image_48 || null;
          apelido(id, r.user);
        } else if (SEM_PESSOA.has(r.error)) userCache[id] = id;
        else falhou[id] = Date.now();
      } catch (e) {
        falhou[id] = Date.now();
      }
    }
    return ids.map((id) => (id && userCache[id]) || id || "?");
  }

  function permalink(channel, ts, threadTs) {
    const cfg = meCache || (meCache = readConfig());
    let base = cfg.teamUrl || origin;
    if (!base.endsWith("/")) base += "/";
    let u = base + "archives/" + channel + "/p" + String(ts).replace(".", "");
    if (threadTs && threadTs !== ts) u += "?thread_ts=" + threadTs + "&cid=" + channel;
    return u;
  }

  // corte que não parte um emoji ao meio: metade de um par vira um caractere inválido do outro lado
  // (o state.json deixa de ser gravado)
  function corta(s, n) {
    s = String(s || "");
    return s.length > n && /[\ud800-\udbff]/.test(s.charAt(n - 1)) ? s.slice(0, n - 1) : s.slice(0, n);
  }
  // Listas de verdade. Num text, "- " e "• " são só letras: a lista do Slack existe nos blocos (rich_text_list, como as
  // que o app dele cria). Daqui sai o que mandar: {text, blocks}, com blocks null quando a mensagem não tem lista.
  const MARCAS = ["•", "◦", "▪︎"], ITEM = /^([ \t]*)(?:[•◦▪‣*-]\ufe0e?|(\d{1,3})\.)[ \t]+(\S.*)$/;
  // mrkdwn (já com &amp; &lt; &gt;) -> elementos de uma seção
  function elementos(texto) {
    const solta = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const tok = [], guarda = (e) => "\u0001" + (tok.push(e) - 1) + "\u0002";
    const s = texto.replace(/[\u0001\u0002]/g, "")
      .replace(/`([^`\n]+)`/g, (_, c) => guarda({ type: "text", text: solta(c), style: { code: true } }))
      .replace(/<([^<>|\n]+)(?:\|([^<>\n]*))?>/g, (m, a, nome) => {
        const x = /^(?:@([UW][A-Z0-9]+)|#([CG][A-Z0-9]+)|!(here|channel|everyone)|!subteam\^([A-Z0-9]+)|((?:https?|mailto):.+))$/.exec(a);
        if (!x) return nome ? guarda({ type: "text", text: solta(nome) }) : m;
        return guarda(x[1] ? { type: "user", user_id: x[1] } : x[2] ? { type: "channel", channel_id: x[2] }
          : x[3] ? { type: "broadcast", range: x[3] } : x[4] ? { type: "usergroup", usergroup_id: x[4] }
          : { type: "link", url: solta(x[5]), ...(nome ? { text: solta(nome) } : {}) });
      })
      .replace(/https?:\/\/[^\s<>\u0001]*[^\s<>\u0001.,;:!?)\]'"*_~]/g, (u) => guarda({ type: "link", url: solta(u) }));
    const out = [];
    const folha = (t, st) => {
      const poe = (e) => { const style = { ...st, ...e.style }; out.push(Object.keys(style).length ? { ...e, style } : e); };
      t.split(/(\u0001\d+\u0002|(?<!\d):(?:[+-]1|100|(?=[\w+'-]*[a-z])[a-z0-9_+'-]+)(?:::skin-tone-\d)?:)/).forEach((x, i) => {
        if (!x) return;
        if (!(i % 2)) return poe({ type: "text", text: solta(x) });
        if (x[0] === "\u0001") return poe(tok[+x.slice(1, -1)]);
        const [nome, tom] = x.slice(1, -1).split("::skin-tone-");
        poe({ type: "emoji", name: nome, ...(tom ? { skin_tone: +tom } : {}) });
      });
    };
    const estilos = (t, st) => {
      const m = /(^|[\s(\u0002*_~])([*_~])(?=\S)((?:(?!\2)[^\n])+)(?<=\S)\2(?=[\s).,!?:;\u0001*_~]|$)/.exec(t);
      if (!m) return folha(t, st);
      folha(t.slice(0, m.index) + m[1], st);
      estilos(m[3], { ...st, [{ "*": "bold", _: "italic", "~": "strike" }[m[2]]]: true });
      estilos(t.slice(m.index + m[0].length), st);
    };
    estilos(s, {});
    return out;
  }
  function comListas(texto) {
    const t = String(texto || ""), blocos = [], linhas = [], partes = t.split(/```([\s\S]*?)```/);
    let secao = [], cit = [], lista = null, niveis = [], tem = false;
    const fecha = (fim) => {
      if (cit.length) blocos.push({ type: "rich_text_quote", elements: elementos(cit.join("\n")) });
      const e = secao.length ? elementos(secao.join("\n") + (fim ? "" : "\n")) : [];
      if (e.length) blocos.push({ type: "rich_text_section", elements: e });
      secao = []; cit = [];
    };
    partes.forEach((p, i) => {
      if (i % 2) {
        fecha(); lista = null; niveis = [];
        const c = p.replace(/^\n|\n$/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
        if (c) blocos.push({ type: "rich_text_preformatted", elements: [{ type: "text", text: c }], border: 0 });
        return linhas.push("```" + p + "```");
      }
      const novas = [], ls = p.split("\n");
      // a quebra colada no bloco de código não é uma linha em branco
      const de = i && ls[0] === "" ? 1 : 0, ate = i < partes.length - 1 && ls.length > de && ls[ls.length - 1] === "" ? ls.length - 1 : ls.length;
      ls.forEach((l, n) => {
        if (n < de || n >= ate) return novas.push(l);
        const m = ITEM.exec(l), q = !m && /^&gt; ?(.*)$/.exec(l);
        if (!m) {
          lista = null;
          if (l.trim()) niveis = [];
          if (q ? secao.length : cit.length) fecha();
          (q ? cit : secao).push(q ? q[1] : l);
          return novas.push(l);
        }
        fecha(); tem = true;
        const recuo = m[1].replace(/\t/g, "    ").length, num = m[2] && +m[2], style = num != null ? "ordered" : "bullet";
        while (niveis.length && recuo < niveis[niveis.length - 1]) niveis.pop();
        if (!niveis.length || recuo > niveis[niveis.length - 1]) niveis.push(recuo);
        const indent = Math.min(niveis.length - 1, 8);
        if (!lista || lista.style !== style || lista.indent !== indent) {
          blocos.push(lista = { type: "rich_text_list", style, indent, border: 0, elements: [], ...(num > 1 ? { offset: num - 1 } : {}) });
        }
        lista.elements.push({ type: "rich_text_section", elements: elementos(m[3]) });
        novas.push("    ".repeat(indent) + (num != null ? num + "." : MARCAS[indent % 3]) + " " + m[3]);
      });
      linhas.push(novas.join("\n"));
    });
    fecha(true);
    return tem ? { text: linhas.join(""), blocks: JSON.stringify([{ type: "rich_text", elements: blocos }]) } : { text: t, blocks: null };
  }
  // A formatação faz parte do que a pessoa aprovou. Devolve a recusa para revisão.
  async function comBlocos(metodo, params, texto, sem) {
    const { text, blocks } = comListas(texto);
    return api(metodo, { ...params, text, ...(blocks ? { blocks } : sem) });
  }
  // o texto de reserva do Slack numa mensagem (ou anexo) de app feita só de blocos
  const RESERVA = /^(?:This content can't be displayed\.|\[no preview available\])$/;
  // texto dos blocos de um app (Block Kit): cabeçalho, seções e campos, contexto e texto rico
  function textoBlocos(blocos) {
    const rico = (e) => !e ? "" : e.type === "text" ? e.text || ""
      : e.type === "user" ? "<@" + e.user_id + ">" : e.type === "channel" ? "<#" + e.channel_id + ">"
      : e.type === "usergroup" ? "<!subteam^" + e.usergroup_id + ">" : e.type === "broadcast" ? "<!" + e.range + ">"
      : e.type === "link" ? "<" + e.url + (e.text ? "|" + e.text : "") + ">" : e.type === "emoji" ? ":" + e.name + ":"
      : e.type === "rich_text_list" ? (e.elements || []).map((s, i) => "    ".repeat(e.indent || 0) +
        (e.style === "ordered" ? (e.offset || 0) + i + 1 + "." : MARCAS[(e.indent || 0) % 3]) + " " + rico(s)).join("\n")
      : (e.elements || []).map(rico).join("");
    // a seção antes de uma lista já termina em quebra de linha: não vira linha em branco
    const junta = (ps) => ps.reduce((t, x) => t + (t && !t.endsWith("\n") ? "\n" : "") + x, "");
    const out = [];
    for (const b of Array.isArray(blocos) ? blocos : []) {
      if (!b) continue;
      if (b.type === "rich_text") out.push(junta((b.elements || []).map(rico)).trimEnd());
      else if (b.type === "context") out.push((b.elements || []).map((e) => (e && e.text) || "").filter(Boolean).join(" "));
      else out.push(...[b.text, ...(b.fields || [])].map((t) => (t && typeof t.text === "string" && t.text) || ""));
    }
    return corta(out.filter(Boolean).join("\n"), 3000);
  }
  // o que a pessoa (ou o app) escreveu: o text, ou os blocos quando o text é só a reserva do Slack
  function corpo(x) {
    const t = x.text || "";
    return t && !RESERVA.test(t.trim()) ? t : textoBlocos(x.blocks) || t;
  }
  // um anexo em texto. Mensagem compartilhada: como o Slack resume ("[data] pessoa: texto"). De app: o
  // pré-texto, o título, o texto (ou os blocos) e os campos ("Responsável: @Ana")
  function textoAnexo(a) {
    if (!a) return "";
    if (a.is_share || a.is_msg_unfurl) return a.fallback || a.text || "";
    const t = [a.pretext, a.title || a.author_name, a.text || textoBlocos(a.blocks)]
      .concat((a.fields || []).map((f) => f && [f.title, f.value].filter(Boolean).join(": "))).filter(Boolean).join("\n");
    return t || (RESERVA.test(a.fallback || "") ? "" : a.fallback || "");
  }
  // texto da mensagem; arquivos viram uma linha descritiva. Anexos: sem texto, qualquer um; com texto, o de app e a
  // mensagem compartilhada (a prévia de um link colado, do Slack ou de um app como o GitHub, não é o que a pessoa
  // disse). soDela: só o que a pessoa escreveu (o jeito de escrever e as promessas dela não saem da mensagem de
  // outro que ela compartilhou)
  function textOf(x, soDela) {
    let t = corpo(x);
    const files = (x.files || []).map((f) => f.title || f.name).filter(Boolean);
    if (files.length) t += (t ? "\n" : "") + "📎 " + files.join(", ");
    // o áudio que o próprio Slack transcreveu (nem todo plano faz): o começo do que foi dito
    for (const f of x.files || []) {
      const tr = (f && f.transcription) || {}, dito = tr.status === "complete" && tr.preview && String(tr.preview.content || "").trim();
      if (dito) t += "\n“" + corta(dito, 1500) + (tr.preview.has_more ? "…" : "") + "”";
    }
    const anexos = (x.attachments || []).filter((a) => a && (!t || (!soDela && (a.is_share || a.is_msg_unfurl ||
      !(a.from_url || a.original_url || a.app_unfurl_url || a.is_app_unfurl)))));
    const ta = corta(anexos.map(textoAnexo).filter(Boolean).join("\n"), 2000);
    if (ta) t += (t ? "\n" : "") + ta;
    return t;
  }
  // as mensagens do Slack que esta encaminhou (ou cujo link ela colou): de onde são, e o que dizem
  function partilhadas(x) {
    const out = [];
    for (const a of x.attachments || []) {
      const l = a && (a.is_share || a.is_msg_unfurl) && /\/archives\/([A-Z0-9]+)\/p(\d{10})(\d{6})/.exec(a.from_url || "");
      if (!l) continue;
      const th = /[?&]thread_ts=([\d.]+)/.exec(a.from_url);
      out.push({ channel: a.channel_id || l[1], ts: a.ts || l[2] + "." + l[3], thread_ts: th ? th[1] : null, user: a.author_id || null,
                 de: a.author_name || "", text: corta(a.text || a.fallback || "", 600), label: a.channel_name ? "#" + a.channel_name : null });
    }
    return out.length ? { partilha: out.slice(0, 5) } : {};
  }
  function useful(x) {
    return x && x.type === "message" && textOf(x) &&
      (x.subtype == null || x.subtype === "thread_broadcast" || x.subtype === "file_share");
  }

  async function fmt(channel, msgs) {
    const names = await resolveUsers(msgs.map((x) => x.user));
    const textos = msgs.map((x) => textOf(x));
    await resolverCanais(textos);
    return msgs.map((x, i) => ({
      ts: x.ts,
      user: x.user,
      userName: names[i],
      avatar: avatarCache[x.user] || null,
      text: canais(textos[i]),   // "<#C…|>" vira "<#C…|releases>": a ponte escreve "#releases"
      bot: !!(x.bot_id || x.subtype === "bot_message") || x.user === "USLACKBOT",   // app (GitHub, CI, alerta)
      ...partilhadas(x),
      // O recado que acompanha um encaminhamento pode provar uma entrega. A citação sozinha não.
      ...((x.attachments || []).some(a => a && (a.is_share || a.is_msg_unfurl)) ? {comentario: corpo(x)} : {}),
      reply_count: x.reply_count || 0,
      thread_ts: x.thread_ts && x.thread_ts !== x.ts ? x.thread_ts : null,
      permalink: permalink(channel, x.ts, x.thread_ts),
    }));
  }

  // Respostas de uma thread depois de oldestTs (com páginas: thread com mais de 200 respostas não trava;
  // o Slack devolve das mais antigas para as mais novas, então as novas só vêm indo até o fim)
  async function replies(channel, threadTs, oldestTs) {
    const old = parseFloat(oldestTs || 0);
    let todas = [], cursor = null, completa = false;
    for (let n = 0; n < 10; n++) {
      const q = { channel, ts: threadTs, limit: 200 };
      if (old) q.oldest = tsSlack(String(oldestTs));
      if (cursor) q.cursor = cursor;
      const r = await api("conversations.replies", q);
      if (!r.ok) {
        if (!n) return { ok: false, error: r.error };
        break;
      }
      todas = todas.concat(r.messages || []);
      cursor = r.has_more && r.response_metadata && r.response_metadata.next_cursor;
      if (!cursor) { completa = true; break; }
    }
    // parou no meio (falha numa página, thread enorme): `ate` diz até onde chegou, a próxima coleta segue dali
    let ate = String(oldestTs || 0);
    for (const x of todas) if (parseFloat(x.ts) > parseFloat(ate)) ate = x.ts;
    const vistas = new Set();
    return { ok: true, completa, ate,
             messages: todas.filter((x) => useful(x) && parseFloat(x.ts) > old && !vistas.has(x.ts) && vistas.add(x.ts)) };
  }

  // conversations.history só com `oldest` começa pelas mensagens mais ANTIGAS do período: numa conversa movimentada, as
  // que acabaram de chegar ficam de fora. Aqui nenhuma chamada usa `oldest` sozinho: vêm as mais novas, e o corte é nosso.
  const desdeTs = (ts) => (x) => parseFloat(x.ts) > parseFloat(ts || 0);

  // Mensagens novas (depois de oldestTs) de uma conversa acompanhada.
  //  - com threadTs: a thread inteira (pai + respostas);
  //  - sem threadTs: o canal/DM, INCLUINDO respostas novas nas threads dele —
  //    no Slack real quase tudo acontece em thread. conhecidas (a ponte guarda): raiz -> até onde as
  //    respostas daquela thread já foram lidas; volta em `threads`, atualizado.
  const semanaVista = {}; // canal -> quando o Fio olhou a última semana dele inteira
  const edicaoVista = {}; // canal -> desde quando as edições já foram devolvidas
  const proximaAberta = {}; // rodízio de threads com tarefas ainda abertas fora da página do canal
  async function history(channel, oldestTs, threadTs, conhecidas, inteira, abertas) { // inteira: a semana já, sem esperar os 2 min
    const old = parseFloat(oldestTs || 0);
    const conh = conhecidas || {};
    let msgs = [], lidas = null, editadas = [];
    if (threadTs) {
      const r = await replies(channel, threadTs, old);
      if (!r.ok) return { ok: false, error: r.error, channel };
      msgs = r.messages;
    } else {
      // a cada 2 min, a última semana inteira: a raiz de uma thread que ganhou resposta pode estar longe do fim
      // (canal parado há mais de uma semana: desde o last_ts, numa chamada só, sem buscar o meio toda vez)
      const agora = Date.now() / 1000;
      const semana = old && (inteira || agora - (semanaVista[channel] || 0) >= 120);
      const inicio = semana ? Math.min(old, Math.floor(agora - 7 * 86400)) : 0;
      const r = await api("conversations.history", { channel, limit: semana ? 200 : 30 });
      if (!r.ok) return { ok: false, error: r.error, channel };
      if (semana) semanaVista[channel] = agora;
      // todas as raízes como vieram: a de app (webhook, Workflow), a de chamada (huddle) e a apagada não entram
      // como mensagem, mas a thread delas entra (é lá que alguém escreve "@você pega esse até amanhã?")
      let todas = (r.messages || []).filter(desdeTs(inicio));
      // a conversa andou mais do que esta página desde a última vez (o Fio ficou fechado): busca o meio
      const brutas = r.messages || [];
      const maisVelha = r.has_more && brutas.length ? Math.min(...brutas.map((x) => parseFloat(x.ts)))
        : inicio;
      if (old && maisVelha > old) {
        let cursor = null;
        for (let n = 0; n < 3; n++) {
          const r2 = await api("conversations.history", {
            channel, limit: 200, oldest: tsSlack(String(old)), latest: tsSlack(String(maisVelha)), cursor });
          if (!r2.ok) break;
          todas = todas.concat(r2.messages || []);
          cursor = r2.has_more && r2.response_metadata && r2.response_metadata.next_cursor;
          if (!cursor) break;
        }
      }
      const roots = todas.filter(useful), comThread = todas.filter((x) => x && x.reply_count > 0);
      msgs = roots.filter((x) => parseFloat(x.ts) > old);
      // mensagem já coletada e editada depois (o prazo corrigido): vai à parte, com o texto novo, para a ponte
      // trocar o que guardou. Só as raízes desta página; a data só anda na olhada da semana inteira
      const visto = edicaoVista[channel] || old;
      if (semana || !edicaoVista[channel]) edicaoVista[channel] = agora;
      if (old) editadas = roots.filter((x) => parseFloat(x.ts) <= old && x.edited && parseFloat(x.edited.ts || 0) > visto - 60);
      // threads com resposta nova: as conhecidas desde a última resposta lida, as outras desde oldestTs
      const desde = (x) => String(conh[x.ts] != null ? conh[x.ts] : oldestTs || 0);
      const threads = comThread.filter((x) => parseFloat(x.latest_reply || 0) > parseFloat(desde(x)));
      threads.sort((a, b) => parseFloat(b.latest_reply) - parseFloat(a.latest_reply));
      lidas = {};
      // primeira leitura: só as 5 threads mais recentes; o caderno começa daqui (as outras contam como lidas)
      if (!old) comThread.forEach((x) => { lidas[x.ts] = x.latest_reply || x.ts; });
      for (let i = 0; i < threads.length; i++) {
        const t = threads[i];
        if (i < (old ? 10 : 5)) {
          try {
            const rr = await replies(channel, t.ts, desde(t));
            if (rr.ok) {
              msgs = msgs.concat(rr.messages.filter((x) => x.ts !== t.ts));
              lidas[t.ts] = rr.completa ? t.latest_reply || t.ts : rr.ate;
              continue;
            }
          } catch (e) {}
        }
        if (old) lidas[t.ts] = desde(t); // mais de 10 de uma vez, ou falhou: fica para a próxima coleta
      }
      // raiz ainda sem ponteiro (sem resposta, ou a última já ficou para trás): guarda até onde ela está. A
      // primeira resposta nova vem dela mesmo que o last_ts passe antes (mensagem solta logo depois)
      for (const x of todas)
        if (x && x.ts && lidas[x.ts] == null && conh[x.ts] == null) lidas[x.ts] = x.reply_count > 0 ? x.latest_reply || x.ts : x.ts;
      // Só na consulta da semana. Uma raiz por vez, mesmo que muitos pedidos estejam em aberto.
      // O canal pode ter andado depois da resposta. O ponteiro que vale é o da própria thread.
      if (semana && abertas && abertas.length) {
        const naPagina = new Set(todas.map(x => x.ts));
        const antigas = abertas.filter(ts => !naPagina.has(ts));
        if (antigas.length) {
          const i = (proximaAberta[channel] || 0) % antigas.length, raiz = antigas[i];
          proximaAberta[channel] = i + 1;
          try {
            const rr = await replies(channel, raiz, conh[raiz] || oldestTs);
            if (rr.ok) {
              msgs = msgs.concat(rr.messages.filter(x => x.ts !== raiz));
              lidas[raiz] = rr.ate;
            }
          } catch (e) {} // falhou só esta thread. O ponteiro fica para a próxima vez.
        }
      }
    }
    const seen = new Set();
    msgs = msgs.filter((x) => !seen.has(x.ts) && seen.add(x.ts))
      .sort((a, b) => parseFloat(a.ts) - parseFloat(b.ts));
    if (old && msgs.length > 150) {
      // muita coisa de uma vez (o Fio ficou fechado): ficam as mais antigas e a próxima coleta segue dali
      // (o last_ts para na última que foi; a thread cortada volta a apontar para ela)
      msgs = msgs.slice(0, 150);
      const ultima = msgs[msgs.length - 1].ts;
      for (const r in lidas || {}) {
        const antes = String(conh[r] != null ? conh[r] : oldestTs || 0);
        if (parseFloat(lidas[r]) > parseFloat(ultima)) lidas[r] = parseFloat(antes) > parseFloat(ultima) ? antes : ultima;
      }
    } else msgs = msgs.slice(old ? -150 : -60);
    const cfg = meCache || (meCache = readConfig());
    const out = await fmt(channel, msgs);
    out.forEach((m, i) => { m.mencionaMe = textOf(msgs[i]).includes("<@" + cfg.userId + ">"); });
    return { ok: true, channel, messages: out, threads: lidas,
             editadas: editadas.length ? (await fmt(channel, editadas)).map((m, i) => ({ ...m, editada: editadas[i].edited.ts || null,
               mencionaMe: textOf(editadas[i]).includes("<@" + cfg.userId + ">") })) : [] };
  }

  // A mensagem (channel, ts) faz parte de uma thread? Devolve o thread_ts do pai
  // e um trecho do pai (para dar nome à conversa), ou null se for mensagem solta.
  async function threadOf(channel, ts) {
    try {
      const r = await api("conversations.replies", { channel, ts, limit: 1 });
      const m = r.ok && r.messages && r.messages[0];
      if (!m || !m.thread_ts) return null;
      if (m.thread_ts === m.ts && !(m.reply_count > 0)) return null;
      let pai = m;
      if (m.thread_ts !== m.ts) {
        const rp = await api("conversations.replies", { channel, ts: m.thread_ts, limit: 1 });
        if (rp.ok && rp.messages && rp.messages[0]) pai = rp.messages[0];
      }
      // o título: o texto da raiz, ou os blocos dela (raiz de app ou do Workflow vem com o texto de reserva)
      return { thread_ts: m.thread_ts, texto: corta(corpo(pai), 200), user: pai.user };
    } catch (e) {
      return null;
    }
  }

  // Nome legível de uma conversa: "#canal", "@Pessoa" (DM) ou "Ana, Rui" (grupo).
  async function channelName(channel) {
    if (chanCache[channel]) return chanCache[channel];
    let out = channel;
    try {
      const r = await api("conversations.info", { channel });
      const c = r.ok && r.channel;
      if (c) {
        if (c.is_im && c.user) out = "@" + (await resolveUsers([c.user]))[0];
        else if (c.is_mpim) {
          await resolveUsers([(meCache || (meCache = readConfig())).userId]); // o seu apelido sai do nome do grupo
          out = mpimLabel(c.name || "");
        }
        else if (c.name) out = "#" + c.name;
      }
    } catch (e) {}
    if (out !== channel) chanCache[channel] = out;
    return out;
  }
  function mpimLabel(name) {
    // mpdm-rui--ana--lucas-1  ->  "Ana, Rui": o primeiro nome de cada um, em ordem como no Slack, sem você
    // (grupo com nome próprio fica com o nome)
    if (name && !/^mpdm-/.test(name)) return name;
    const p = name.replace(/^mpdm-/, "").replace(/-\d+$/, "").split("--").filter((h) => h && h !== meApelido);
    const nomes = p.map((h) => String(apelidoCache[h] || h.replace(/[._]+/g, " ")).trim())
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    const primeiros = nomes.map((n) => n.split(/\s+/)[0]);
    // dois com o mesmo primeiro nome: os dois com o nome inteiro
    const lista = primeiros.map((n, i) => (primeiros.filter((x) => x === n).length > 1 ? nomes[i] : n));
    return lista.length ? lista.map((n) => n.charAt(0).toUpperCase() + n.slice(1)).join(", ") : "grupo";
  }

  // mensagens que me marcaram (fora das conversas acompanhadas também)
  async function mentions(oldestTs, quantas, uid) {
    const cfg = meCache || (meCache = readConfig());
    try {
      const r = await api("search.messages", {
        query: `<@${uid || cfg.userId}>`,
        count: quantas || 20,
        sort: "timestamp",
        sort_dir: "desc",
      });
      if (r.ok === false) return { ok: false, error: r.error };
      const matches = (r.messages && r.messages.matches) || [];
      const out = [];
      const old = parseFloat(oldestTs || 0);
      for (const x of matches) {
        if (old && parseFloat(x.ts) <= old) continue;
        const ch = x.channel || {};
        let label = ch.name ? "#" + ch.name : ch.id;
        if (ch.is_im || /^D/.test(ch.id || "")) {
          const who = /^U[A-Z0-9]+$/.test(ch.name || "") ? ch.name : x.user;
          label = "@" + (await resolveUsers([who]))[0];
        } else if (ch.is_mpim) { await resolveUsers([cfg.userId]); label = mpimLabel(ch.name || ""); }
        const tm = /[?&]thread_ts=([\d.]+)/.exec(x.permalink || "");
        // de app (webhook, Workflow Builder, alerta): não é uma pessoa pedindo, e o nome é o do app
        const bot = !!(x.bot_id || x.subtype === "bot_message" || (!x.user && x.username));
        out.push({
          ts: x.ts,
          user: x.user,
          userName: !x.user && x.username ? x.username : (await resolveUsers([x.user]))[0],
          avatar: avatarCache[x.user] || null,
          text: x.text,
          bot,
          channel: ch.id,
          channelName: label,
          dm: !!(ch.is_im || /^D/.test(ch.id || "")),
          thread_ts: tm ? tm[1] : null,
          permalink: x.permalink || permalink(ch.id, x.ts),
        });
      }
      return { ok: true, matches: out };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  // Suas conversas, da mais recente para a mais antiga, com não lidas e
  // menções (client.counts é o que a própria barra lateral do Slack usa).
  let convCache = null, convAt = 0;
  const procuradas = new Set();
  const infoCache = {}; // favorita ou conversa de seção que não veio na sua lista: id -> { c, at }
  async function recentes(limite, extras) {
    const cc = await api("client.counts", { thread_count_by_channel: "true" });
    if (!cc.ok) return { ok: false, error: cc.error };
    // conversa direta que acabou de nascer: sem buscar a lista de novo, ficaria sem nome por até 10 min
    const novas = (cc.ims || []).filter((x) => convCache && !convCache[x.id] && !procuradas.has(x.id));
    if (!convCache || novas.length || Date.now() - convAt > 10 * 60 * 1000) {
      for (const x of novas) procuradas.add(x.id);   // se a lista não a trouxer, não insiste
      const mapa = {};
      let cursor = "", completa = true;
      for (let i = 0; i < 5; i++) {
        const r = await api("users.conversations", {
          types: "public_channel,private_channel,mpim,im", limit: 200,
          exclude_archived: "true", cursor: cursor || null,
        });
        if (!r.ok) { completa = false; break; }
        for (const c of r.channels || []) mapa[c.id] = c;
        cursor = r.response_metadata && r.response_metadata.next_cursor;
        if (!cursor) break;
      }
      // uma falha no meio não apaga a lista que já funcionava; sem lista, fica com o pedaço e tenta de novo
      if (completa) { convCache = mapa; convAt = Date.now(); }
      else if (!convCache) convCache = mapa;
    }
    try { await resolveUsers([(meCache || (meCache = readConfig())).userId]); } catch (e) {} // o seu apelido sai do nome dos grupos
    const todos = [].concat(cc.channels || [], cc.mpims || [], cc.ims || []);
    // canais em que você está mas que o client.counts não trouxe
    const vistos = new Set(todos.map((x) => x.id));
    for (const id in convCache) {
      const c = convCache[id];
      if (!vistos.has(id) && !c.is_im && !c.is_mpim && !c.is_archived) todos.push({ id, latest: null });
    }
    todos.sort((a, b) => parseFloat(b.latest || 0) - parseFloat(a.latest || 0));
    // muitos nomes de DM para descobrir: uma lista de pessoas resolve de uma vez
    const faltam = todos.filter((x) => { const c = convCache[x.id] || {}; return c.is_im && c.user && !userCache[c.user]; }).length;
    if (faltam > 8) { try { await usuarios(); } catch (e) {} }
    // favoritas e conversas das seções do Slack vêm sempre, mesmo paradas (além do limite)
    const lista = todos.slice(0, limite || 40), ja = new Set(lista.map((x) => x.id));
    const sempre = new Set((Array.isArray(extras) ? extras : []).filter((id) => /^[CDG][A-Z0-9]+$/.test(String(id))));
    for (const x of todos) if (sempre.has(x.id) && !ja.has(x.id)) { lista.push(x); ja.add(x.id); }
    let infos = 0;
    for (const id of sempre) {
      if (ja.has(id)) continue;
      let i = infoCache[id];
      if (!convCache[id] && (!i || Date.now() - i.at > 10 * 60 * 1000) && infos++ < 20) {
        let r = null;
        try { r = await api("conversations.info", { channel: id }); } catch (e) {}
        // rede ou limite: fica com o que já sabia; conversa que não existe mais sai
        const novo = r && r.ok ? r.channel : r && r.error === "channel_not_found" ? null : (i && i.c) || null;
        i = infoCache[id] = { c: novo, at: Date.now() };
      }
      const c = convCache[id] || (i && i.c);
      // direta que você fechou no Slack: continua nas favoritas do Fio, mas não na seção, como lá
      if (c && !c.is_archived) { lista.push({ id, latest: null, fechada: !!(c.is_im || c.is_mpim) }); ja.add(id); }
    }
    const out = [];
    for (const x of lista) {
      const c = convCache[x.id] || (infoCache[x.id] || {}).c || {};
      let label = c.name ? "#" + c.name : x.id, tipo = "canal", user = null;
      if (c.is_im || /^D/.test(x.id)) {
        tipo = "dm"; user = c.user || null;
        if (user === (meCache && meCache.userId)) label = "@você (notas)";
        else if (user) label = "@" + (await resolveUsers([user]))[0];
      } else if (c.is_mpim) { tipo = "grupo"; label = mpimLabel(c.name || ""); }
      else if (c.is_private) tipo = "privado";
      const pr = c.properties || {}, marcas = {};
      if (user && ehApp[user]) marcas.app = true;
      if (user && user === (meCache && meCache.userId)) marcas.eu = true;
      if (x.fechada) marcas.fechada = true;
      if (c.is_ext_shared) marcas.externa = true;
      if (lateralCache && lateralCache.mudas.has(x.id)) marcas.muda = true;
      // parada há mais de 30 dias: nas diretas e nos grupos o Slack diz; nos canais vale a data da última mensagem
      if (pr.is_dormant || (/^(canal|privado)$/.test(tipo) && parseFloat(x.latest || 0) < Date.now() / 1000 - 30 * 86400)) marcas.parada = true;
      if (lateralCache && lateralCache.usaPrioridade && c.priority) marcas.prioridade = Math.round(c.priority * 100) / 100;
      out.push({
        id: x.id, label, tipo, user, avatar: user ? avatarCache[user] || null : null,
        latest: x.latest || null, unread: !!x.has_unreads, mentions: x.mention_count || 0,
        nome: c.name || null, tema: corta((c.topic || {}).value, 140) || null, ...marcas,
      });
    }
    return { ok: true, conversas: out, threads: cc.threads || null };
  }

  // Manda uma mensagem sua (só quando você clica em Enviar no Fio).
  async function post(channel, text, threadTs) {
    const r = await comBlocos("chat.postMessage", { channel, thread_ts: threadTs || null, unfurl_links: "true" }, text);
    return r.ok ? { ok: true, ts: r.ts } : { ok: false, error: r.error };
  }

  // As SUAS mensagens (busca "from:você"), da mais nova para a mais velha:
  // é com elas que o Fio aprende o seu jeito de escrever. Só leitura.
  async function meusTextos(paginas) {
    const cfg = meCache || (meCache = readConfig());
    return textosDe(cfg.userId, paginas);
  }
  // As mensagens recentes de uma pessoa (a busca do Slack: só o que você pode ver).
  async function textosDe(uid, paginas) {
    const out = [];
    for (let p = 1; p <= (paginas || 6); p++) {
      const r = await api("search.messages", {
        query: `from:<@${uid}>`, count: 100, page: p, sort: "timestamp", sort_dir: "desc",
      });
      if (!r.ok) { if (!out.length) return { ok: false, error: r.error }; break; }
      for (const x of (r.messages && r.messages.matches) || []) {
        const ch = x.channel || {};
        const tm = /[?&]thread_ts=([\d.]+)/.exec(x.permalink || "");
        const dm = !!(ch.is_im || /^D/.test(ch.id || ""));
        let label = ch.name ? "#" + ch.name : ch.id;
        if (dm && /^U[A-Z0-9]+$/.test(ch.name || "")) label = "@" + (await resolveUsers([ch.name]))[0];
        else if (ch.is_mpim) label = mpimLabel(ch.name || "");
        out.push({
          ts: x.ts, user: x.user, text: textOf(x, true), channel: ch.id, label,
          tipo: dm ? "dm" : ch.is_mpim ? "grupo" : "canal",
          thread_ts: tm ? tm[1] : null,
          permalink: x.permalink || permalink(ch.id, x.ts),
        });
      }
      const pg = r.messages && r.messages.paging;
      if (!pg || p >= pg.pages) break;
    }
    return { ok: true, mensagens: out };
  }

  // Busca nas mensagens de todo o Slack (o mesmo que a busca do app; só o que você pode ver).
  // relevantes: as que mais combinam primeiro (a pergunta ao Claude); senão, da mais nova para a mais antiga.
  async function buscar(q, pagina, relevantes) {
    const r = await api("search.messages", { query: q, count: 30, page: pagina || 1, sort: relevantes ? "score" : "timestamp", sort_dir: "desc" });
    if (!r.ok) return { ok: false, error: r.error };
    const ms = (r.messages && r.messages.matches) || [];
    const out = [];
    for (const x of ms) {
      const ch = x.channel || {};
      const dm = !!(ch.is_im || /^D/.test(ch.id || ""));
      let label = ch.name ? "#" + ch.name : ch.id;
      if (dm && /^U[A-Z0-9]+$/.test(ch.name || "")) label = "@" + (await resolveUsers([ch.name]))[0];
      else if (ch.is_mpim) label = mpimLabel(ch.name || "");
      const tm = /[?&]thread_ts=([\d.]+)/.exec(x.permalink || "");
      out.push({
        ts: x.ts, user: x.user, userName: (await resolveUsers([x.user]))[0], avatar: avatarCache[x.user] || null,
        text: textOf(x), channel: ch.id, label, tipo: dm ? "dm" : ch.is_mpim ? "grupo" : "canal",
        reply_count: x.reply_count || 0,
        thread_ts: x.thread_ts || (tm ? tm[1] : null), permalink: x.permalink || permalink(ch.id, x.ts),
      });
    }
    const pg = (r.messages && r.messages.paging) || {};
    return { ok: true, itens: out, total: (r.messages && r.messages.total) || out.length, pagina: pg.page || 1, paginas: pg.pages || 1 };
  }

  // As SUAS mensagens numa conversa, da mais nova para a mais velha: os modelos de uma rotina. Só leitura.
  // A busca alcança as de meses atrás; se ela não trouxer nada desta conversa, vale o histórico recente.
  async function minhasEm(channel, q) {
    const eu = (meCache || (meCache = readConfig())).userId;
    let c = (convCache || {})[channel];
    if (!c) { try { const i = await api("conversations.info", { channel }); if (i.ok) c = i.channel; } catch (e) {} }
    c = c || {};
    const onde = c.is_im && c.user ? `<@${c.user}>` : c.name ? "#" + c.name : `<#${channel}>`;
    const out = [], ja = new Set();
    const junta = (x) => {
      if (!x || !x.ts || ja.has(x.ts) || x.user !== eu || (x.subtype && !["file_share", "thread_broadcast"].includes(x.subtype))) return;
      const arquivos = (x.files || []).map((f) => f.title || f.name).filter(Boolean), texto = corpo(x);
      if (!texto && !arquivos.length) return;
      const tm = /[?&]thread_ts=([\d.]+)/.exec(x.permalink || ""), th = x.thread_ts || (tm && tm[1]) || null;
      ja.add(x.ts); out.push({ ts: x.ts, texto, arquivos, th: th === x.ts ? null : th });
    };
    const r = await api("search.messages", { query: `from:<@${eu}> in:${onde}${q ? " " + q : ""}`, count: 60, sort: "timestamp", sort_dir: "desc" });
    for (const x of (r.ok && r.messages && r.messages.matches) || []) if (((x.channel || {}).id || channel) === channel) junta(x);
    if (!out.length) {
      let antes = null, h = null;
      for (let p = 0; p < 4 && out.length < 40; p++) {
        h = await api("conversations.history", { channel, limit: 200, latest: antes, inclusive: antes ? "false" : null });
        if (!h.ok) return { ok: false, error: h.error };
        const ms = h.messages || [];
        for (const x of ms) if (!q || corpo(x).toLowerCase().includes(q.toLowerCase())) junta(x);
        if (!h.has_more || !ms.length) break;
        antes = ms[ms.length - 1].ts;
      }
    }
    return { ok: true, itens: out.sort((a, b) => Number(b.ts) - Number(a.ts)).slice(0, 40) };
  }

  // Mensagens agendadas (o mesmo "Agendar mensagem" do Slack).
  async function agendar(channel, text, postAt, threadTs) {
    const r = await comBlocos("chat.scheduleMessage", { channel, post_at: String(Math.round(postAt)), thread_ts: threadTs || null }, text);
    return r.ok ? { ok: true, id: r.scheduled_message_id, post_at: r.post_at } : { ok: false, error: r.error };
  }
  async function agendadas() {
    const r = await api("chat.scheduledMessages.list", { limit: 100 });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, itens: (r.scheduled_messages || []).map((x) => ({
      id: x.id, channel: x.channel_id, post_at: x.post_at, text: x.text || "", thread_ts: x.thread_ts || null })) };
  }
  async function desagendar(channel, id) {
    const r = await api("chat.deleteScheduledMessage", { channel, scheduled_message_id: id });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }

  // A última mensagem de cada conversa, numa consulta só (a mesma que a barra
  // lateral do Slack usa): o Fio só relê as conversas acompanhadas que mudaram.
  async function ultimas() {
    const cc = await api("client.counts", {});
    if (!cc.ok) return { ok: false, error: cc.error };
    const out = {}, diretas = {}, marcas = {};
    for (const x of [...(cc.channels || []), ...(cc.ims || []), ...(cc.mpims || [])]) out[x.id] = x.latest || null;
    // para a ponte saber já o que pede você: diretas e grupos pela última mensagem, canais e threads pelas marcações
    for (const x of [...(cc.ims || []), ...(cc.mpims || [])]) diretas[x.id] = x.latest || null;
    for (const x of [...(cc.channels || []), { id: "threads", ...(cc.threads || {}) }]) if (x.mention_count) marcas[x.id] = x.mention_count;
    return { ok: true, ultimas: out, diretas, marcas };
  }

  // Quem é a pessoa agora: status do Slack ("Em reunião"), se está online, e-mail.
  // A DM com alguém (a mesma que o Slack abre ao clicar na pessoa): só devolve o id, não escreve nada
  async function dmCom(uid) {
    const r = await api("conversations.open", { users: uid, return_im: true });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, channel: (r.channel || {}).id };
  }

  async function pessoa(uid) {
    const r = await api("users.info", { user: uid });
    if (!r.ok) return { ok: false, error: r.error };
    const u = r.user || {}, p = u.profile || {};
    let presenca = null;
    try { const q = await api("users.getPresence", { user: uid }); if (q.ok) presenca = q.presence; } catch (e) {}
    const nome = u.real_name || p.real_name || p.display_name || u.name || uid;
    if (!userCache[uid] || userCache[uid] === uid) userCache[uid] = nome; // o id no lugar do nome era uma falha
    apelido(uid, u);
    return {
      ok: true, id: uid, nome, avatar: p.image_72 || p.image_48 || avatarCache[uid] || null,
      email: p.email || null, cargo: p.title || null, status: p.status_text || "",
      status_emoji: p.status_emoji || "", status_ate: p.status_expiration || 0, presenca,
    };
  }

  // Um pedaço de conversa (DM, canal ou thread), para o Fio ver quem falou por
  // último, se alguém está esperando você e se você já reagiu. Só leitura.
  // o Slack devolve vazio se o ts tiver mais de 6 casas decimais
  function tsSlack(t) {
    if (!t) return null;
    const x = String(t);
    return /^\d+(\.\d{1,6})?$/.test(x) ? x : Number(x).toFixed(6);
  }
  // Uma thread até o fim (o Slack devolve das mais antigas para as mais novas, em páginas): a raiz e as
  // últimas `quantas` respostas. desde: só as respostas a partir deste ts (thread longa já lida antes).
  async function threadToda(channel, threadTs, quantas, desde) {
    let raiz = null, resp = [], cursor = null, completa = false;
    for (let n = 0; n < 15; n++) {
      const q = { channel, ts: threadTs, limit: 200, cursor };
      if (desde) { q.oldest = tsSlack(desde); q.inclusive = "true"; }
      const r = await api("conversations.replies", q);
      if (!r.ok) { if (!n) return { ok: false, error: r.error }; break; }
      for (const x of r.messages || []) {
        if (parseFloat(x.ts) === parseFloat(threadTs)) raiz = raiz || x;
        else if (!desde || parseFloat(x.ts) >= parseFloat(desde)) resp.push(x);
      }
      cursor = r.has_more && r.response_metadata && r.response_metadata.next_cursor;
      if (!cursor) { completa = true; break; }
    }
    if (!raiz && desde) {
      const r = await api("conversations.replies", { channel, ts: threadTs, limit: 1 });
      raiz = (r.ok && (r.messages || []).find((x) => parseFloat(x.ts) === parseFloat(threadTs))) || null;
    }
    const vistas = new Set();
    resp = resp.filter((x) => !vistas.has(x.ts) && vistas.add(x.ts)).sort((a, b) => parseFloat(a.ts) - parseFloat(b.ts));
    const cortada = !!desde || resp.length > quantas;
    // incompleta: parou antes do fim (falha numa página, thread enorme); as respostas mais novas faltam
    return { ok: true, raiz, respostas: resp.slice(-quantas), cortada, incompleta: !completa };
  }
  async function ler(channel, threadTs, oldestTs, limite, cursor) {
    const cfg = meCache || (meCache = readConfig());
    let brutas, incompleta = false, proxima;
    if (threadTs && typeof cursor === "string") {
      // Pesquisa longa. A ponte pede cada página separadamente para poder parar entre elas.
      const q = {channel, ts: threadTs, limit: Math.min(limite || 60, 200)};
      if (cursor) q.cursor = cursor;
      const r = await api("conversations.replies", q);
      if (!r.ok) return {ok:false, error:r.error};
      brutas = r.messages || [];
      proxima = r.response_metadata?.next_cursor || "";
      incompleta = !!r.has_more && !proxima;
    } else if (threadTs) {
      // as respostas mais novas é que dizem se alguém respondeu (thread longa: as primeiras não bastam)
      const r = await threadToda(channel, threadTs, Math.min(limite || 60, 200));
      if (!r.ok) return { ok: false, error: r.error };
      brutas = (r.raiz ? [r.raiz] : []).concat(r.respostas);
      incompleta = r.incompleta;
    } else {
      const r = await api("conversations.history", { channel, limit: limite || 20 });
      if (!r.ok) return { ok: false, error: r.error };
      brutas = (r.messages || []).filter(desdeTs(oldestTs)).reverse();
    }
    // a de app sem pessoa (webhook, Workflow: subtype bot_message) também vem, marcada `bot` (fmt): a varredura vê
    // que a menção chegou e que foi de um app, e não deixa o item em Responder de "?"
    brutas = brutas.filter((x) => useful(x) || (x && x.type === "message" && x.subtype === "bot_message" && textOf(x)));
    const out = await fmt(channel, brutas);
    out.forEach((m, i) => {
      const x = brutas[i];
      m.reagi = (x.reactions || []).some((r) => (r.users || []).includes(cfg.userId));
      // você respondeu na thread desta mensagem (conta como resposta, igual a reagir)
      m.respondi = !threadTs && (x.reply_users || []).includes(cfg.userId);
      m.mencionaMe = (x.text || "").includes("<@" + cfg.userId + ">");
      m.raw = x.text || "";
      if (incompleta) m.incompleta = true; // vai junto de cada mensagem: a ponte repassa só a lista
    });
    return { ok: true, messages: out, incompleta, ...(proxima === undefined ? {} : {proxima}) };
  }

  // A mensagem de outra pessoa logo antes da sua (o que você estava respondendo).
  async function anterior(channel, ts, threadTs) {
    const cfg = meCache || (meCache = readConfig());
    let lista = [];
    try {
      if (threadTs) {
        const r = await api("conversations.replies", { channel, ts: threadTs, latest: ts, inclusive: false, limit: 100 });
        lista = ((r.ok && r.messages) || []).filter((m) => parseFloat(m.ts) < parseFloat(ts)).reverse();
      } else {
        const r = await api("conversations.history", { channel, latest: ts, inclusive: false, limit: 6 });
        lista = (r.ok && r.messages) || [];
      }
    } catch (e) { return null; }
    const m = lista.find((m) => m.user && m.user !== cfg.userId && textOf(m));
    if (!m || parseFloat(ts) - parseFloat(m.ts) > 2 * 86400) return null;
    return { userName: (await resolveUsers([m.user]))[0], text: textOf(m), ts: m.ts };
  }

  async function pessoas(ids) {
    await resolveUsers(ids);
    const out = {};
    for (const id of ids) out[id] = { nome: userCache[id] || id, avatar: avatarCache[id] || null };
    return out;
  }

  // ---- a fila de "acompanhar isto" ----
  function enqueue(channel, ts, hint) {
    if (!channel) {
      toast(TXT.semId);
      return;
    }
    pending.push({ channel, ts, hint, at: Date.now() });
    toast(TXT.seguindo);
  }
  function drainPending() {
    return pending.splice(0, pending.length);
  }

  // canal da mensagem (ou o canal aberto agora)
  function channelOf(el) {
    const a = el.closest("[data-msg-channel-id]");
    if (a) return a.getAttribute("data-msg-channel-id");
    const b = el.closest("[data-qa-channel-id]");
    if (b) return b.getAttribute("data-qa-channel-id");
    // listas (DMs, atividade): o item da lista carrega o id da conversa
    const it = el.closest("[data-item-key]");
    if (it && ID_RE.test(it.getAttribute("data-item-key"))) return it.getAttribute("data-item-key");
    const m = location.pathname.match(/\/client\/[^/]+\/([CDG][A-Z0-9]+)/);
    if (m) return m[1];
    return null;
  }
  function tsOf(el) {
    const c = el.closest("[data-msg-ts], [data-qa-ts], [data-ts]");
    if (c) return c.getAttribute("data-msg-ts") || c.getAttribute("data-qa-ts") || c.getAttribute("data-ts");
    const it = el.closest("[data-item-key]");
    const k = it && it.getAttribute("data-item-key");
    return k && /^\d{10}\.\d{6}$/.test(k) ? k : null;
  }

  // ---- botão ao passar o mouse na mensagem ----
  const BTN = "fio-follow-btn";
  // Trocar de IA atualiza também os botões que o Slack já desenhou, sem substituir o quadro.
  function rotulos(seguir, seguindo) {
    if (TXT.seguir === seguir && TXT.seguindo === seguindo) return;
    TXT.seguir = seguir;
    TXT.seguindo = seguindo;
    for (const b of document.querySelectorAll("." + BTN)) {
      b.title = seguir;
      b.setAttribute("aria-label", seguir);
    }
    for (const item of document.querySelectorAll(".fio-menu-item")) item.textContent = "✦  " + seguir;
  }
  function addButton(msg) {
    try {
      // não duplicar dentro de mensagens aninhadas
      if (msg.parentElement && msg.parentElement.closest(MSG_SEL)) return;
      const old = msg.querySelector(":scope > ." + BTN);
      if (old && old.dataset.fioV === String(V)) return;
      if (old) old.remove(); // botão de uma versão anterior do Fio
      const b = document.createElement("button");
      b.className = BTN;
      b.type = "button";
      b.dataset.fioV = String(V);
      b.title = TXT.seguir;
      b.setAttribute("aria-label", TXT.seguir);
      b.textContent = "✦";
      if (getComputedStyle(msg).position === "static") msg.style.position = "relative";
      msg.setAttribute("data-fio-host", "");
      msg.appendChild(b);
    } catch (e) {}
  }

  function scan(root) {
    (root.querySelectorAll ? root.querySelectorAll(MSG_SEL) : []).forEach(addButton);
    if (root.matches && root.matches(MSG_SEL)) addButton(root);
  }

  function style() {
    const velho = document.getElementById("fio-style");
    if (velho && velho.dataset.fioV === V) return;
    if (velho) velho.remove(); // o estilo de uma versão anterior do Fio não conhece o que é novo
    const s = document.createElement("style");
    s.id = "fio-style";
    s.dataset.fioV = V;
    s.textContent = `
      .${BTN}{position:absolute;right:10px;bottom:4px;z-index:40;width:22px;height:22px;
        padding:0;border:0;border-radius:6px;background:transparent;color:rgba(255,255,255,.55);
        font:14px/22px system-ui;cursor:pointer;opacity:0;transition:opacity .12s,color .12s}
      [data-fio-host]:hover > .${BTN}{opacity:1}
      .${BTN}:hover{color:#fff;background:rgba(255,255,255,.08)}
      .fio-menu-item{padding:6px 24px;cursor:pointer;font:15px system-ui}
      .fio-menu-item:hover{background:rgba(255,255,255,.1)}
      .fio-toast{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:99999;
        background:rgba(20,20,20,.96);color:#eee;padding:9px 16px;border-radius:10px;
        font:14px system-ui;transition:opacity .3s}
      /* uma cor por assunto: clara na barra escura, escura na barra clara */
      .${PLACAR} [data-tipo],#${LISTA}{--c:currentColor}
      .${PLACAR} [data-tipo=responder],#${LISTA}.fio-escuro[data-tipo=responder]{--c:#f9a055}
      .${PLACAR} [data-tipo=atrasadas],#${LISTA}.fio-escuro[data-tipo=atrasadas]{--c:#ff9a91}
      .${PLACAR} [data-tipo=hoje],#${LISTA}.fio-escuro[data-tipo=hoje]{--c:#f3c555}
      .${PLACAR} [data-tipo=rotinas],#${LISTA}.fio-escuro[data-tipo=rotinas]{--c:#c9aeff}
      .${PLACAR}.fio-claro [data-tipo=responder],#${LISTA}:not(.fio-escuro)[data-tipo=responder]{--c:#ad4a12}
      .${PLACAR}.fio-claro [data-tipo=atrasadas],#${LISTA}:not(.fio-escuro)[data-tipo=atrasadas]{--c:#b3261e}
      .${PLACAR}.fio-claro [data-tipo=hoje],#${LISTA}:not(.fio-escuro)[data-tipo=hoje]{--c:#7a4d00}
      .${PLACAR}.fio-claro [data-tipo=rotinas],#${LISTA}:not(.fio-escuro)[data-tipo=rotinas]{--c:#6a3fc4}
      /* fundo sólido: a leitura não depende da cor que cada um deu à barra do Slack */
      .${PLACAR}{--f:#17191d;--l:#f1f1f2;display:inline-flex;align-items:center;gap:5px;flex:none;height:28px;margin:0 10px 0 8px;white-space:nowrap;
        cursor:pointer;-webkit-app-region:no-drag}
      .${PLACAR}.fio-claro{--f:#fff;--l:#1d1c1d}
      .${PLACAR} svg{flex:none}
      /* o desenho do Fio abre a tela; o ponto avisa que o Claude respondeu, como no botão da esquerda */
      .${PLACAR} .fio-casa{position:relative;display:inline-flex;align-items:center;justify-content:center;width:30px;height:26px;margin:0;padding:0;border:0;border-radius:8px;
        background:color-mix(in srgb,var(--l) 13%,var(--f));color:var(--l);cursor:pointer}
      .${PLACAR} .fio-casa:hover{background:color-mix(in srgb,var(--l) 22%,var(--f))}
      .${PLACAR} .fio-casa[aria-pressed=true]{background:color-mix(in srgb,var(--l) 30%,var(--f))}
      .${PLACAR} .fio-casa[data-pronta]::after{content:"";position:absolute;top:3px;right:3px;width:7px;height:7px;border-radius:50%;background:currentColor}
      .${PLACAR} .fio-parte{display:inline-flex;align-items:center;gap:5px;height:26px;margin:0;padding:0 9px;border:0;border-radius:8px;
        background:color-mix(in srgb,var(--c) 20%,var(--f));color:var(--l);font:inherit;font-size:13px;line-height:26px;cursor:pointer}
      .${PLACAR} .fio-parte:hover{background:color-mix(in srgb,var(--c) 28%,var(--f))}
      .${PLACAR} .fio-parte[aria-expanded=true]{background:color-mix(in srgb,var(--c) 30%,var(--f))}
      .${PLACAR}.fio-claro .fio-parte{background:color-mix(in srgb,var(--c) 11%,var(--f))}
      .${PLACAR}.fio-claro .fio-parte:hover,.${PLACAR}.fio-claro .fio-parte[aria-expanded=true]{background:color-mix(in srgb,var(--c) 20%,var(--f))}
      .${PLACAR} .fio-parte svg,.${PLACAR} .fio-n{color:var(--c)}
      .${PLACAR} .fio-n{font-weight:700;font-variant-numeric:tabular-nums}
      .${PLACAR}.fio-curto .fio-n~.fio-txt{display:none}
      .${PLACAR}.fio-vazio .fio-parte{padding:0 6px;background:none;color:inherit;opacity:.75}
      .${PLACAR} button:focus-visible,#${LISTA} button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
      #${LISTA}{position:fixed;z-index:99998;box-sizing:border-box;width:min(420px,calc(100vw - 16px));max-height:min(80vh,760px);
        overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;color-scheme:light;padding:0 10px 14px;border-radius:14px;background:#fff;color:#1d1c1d;
        font-size:15px;line-height:22px;box-shadow:0 0 0 1px rgba(0,0,0,.13),0 14px 44px rgba(0,0,0,.24);-webkit-app-region:no-drag}
      #${LISTA}.fio-escuro{color-scheme:dark;background:#1a1d21;color:#e3e4e6;box-shadow:0 0 0 1px rgba(255,255,255,.13),0 14px 44px rgba(0,0,0,.55)}
      #${LISTA} button{border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
      #${LISTA} button:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
      #${LISTA} .fio-topo{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:16px;
        padding:12px 2px 6px 10px;background:inherit}
      #${LISTA} .fio-abrir{flex:none;padding:6px 12px;border-radius:8px;font-size:13px;font-weight:700;opacity:.8}
      #${LISTA} .fio-tit{display:flex;align-items:center;gap:8px;color:var(--c);font-weight:900}
      #${LISTA} .fio-tit .fio-n{font-variant-numeric:tabular-nums;opacity:.8}
      #${LISTA} p{margin:10px 10px 6px;opacity:.8}
      #${LISTA} .fio-item{display:flex;align-items:flex-start;border-radius:10px;cursor:pointer}
      #${LISTA} .fio-item:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
      #${LISTA} .fio-ir{display:grid;flex:1;grid-template-columns:36px minmax(0,1fr) auto;gap:2px 12px;min-width:0;padding:11px 10px;border-radius:10px}
      #${LISTA} .fio-ir:hover{background:none}
      #${LISTA} .fio-ok{display:grid;place-items:center;flex:none;width:32px;height:32px;margin:6px 6px 0 -4px;padding:0;border-radius:50%;opacity:.6}
      #${LISTA} .fio-ok:hover,#${LISTA} .fio-ok:focus-visible{background:color-mix(in srgb,var(--c) 22%,transparent);color:var(--c);opacity:1}
      #${LISTA} .fio-feito{position:sticky;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:12px;margin:12px 0 0;
        padding:8px 6px 8px 14px;border-radius:10px;background:#1d1c1d;color:#fff;font-size:13px;box-shadow:0 14px 0 #fff}
      #${LISTA}.fio-escuro .fio-feito{background:#e3e4e6;color:#1a1d21;box-shadow:0 14px 0 #1a1d21}
      #${LISTA} .fio-feito button{flex:none;padding:5px 12px;border-radius:7px;font-weight:700}
      #${LISTA} .fio-feito button:hover{background:color-mix(in srgb,currentColor 16%,transparent)}
      #${LISTA} .fio-cara{display:grid;place-items:center;width:36px;height:36px;overflow:hidden;border-radius:9px;
        background:color-mix(in srgb,var(--c) 17%,transparent);color:var(--c)}
      #${LISTA} .fio-cara img{width:100%;height:100%;object-fit:cover}
      #${LISTA} .fio-corpo{display:grid;gap:3px;align-content:center;min-height:36px}
      #${LISTA} .fio-t{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere}
      #${LISTA} .fio-d{font-size:13px;line-height:18px;opacity:.72;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #${LISTA} .fio-q{font-size:12px;line-height:22px;opacity:.72;white-space:nowrap}
      #${LISTA} .fio-tarde{opacity:1;font-weight:700;color:#b3261e}
      #${LISTA}.fio-escuro .fio-tarde{color:#ff9a91}
      #${LISTA} .fio-mais{padding:6px 10px 6px 58px;font-size:13px;opacity:.72}
      /* o botão usa as classes do Slack; isto só vale se elas mudarem de nome */
      :where(.${TRILHO}){display:block;width:52px;padding:0;border:0;background:none;color:inherit;font:700 11px/12px inherit;cursor:pointer}
      :where(.${TRILHO} .c-tabs__tab_content){display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;height:68px}
      :where(.${TRILHO} .p-tab_rail__button__icon){display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:8px}
      .${TRILHO}{order:9999}
      .${TRILHO}.fio-sem-lugar{display:none}
      /* o Claude respondeu com a tela fechada */
      .${TRILHO} .p-tab_rail__button__icon{position:relative}
      .${TRILHO}[data-pronta] .p-tab_rail__button__icon::after{content:"";position:absolute;top:3px;right:3px;width:8px;height:8px;border-radius:50%;background:currentColor}
      /* com a tela aberta, o ícone aceso é o do Fio */
      html[data-fio-tela] .p-tab_rail__button--active:not(.${TRILHO}):not(:hover) .p-tab_rail__button__icon{background-color:transparent!important}
      /* a mesma altura das bordas do Slack, que é também a mais baixa das janelas e dos menus dele */
      #${TELA}{position:fixed;z-index:1000;margin:0;padding:0;border:0;visibility:hidden;pointer-events:none}
      html[data-fio-tela] #${TELA}{visibility:visible;pointer-events:auto}`;
    (document.head || document.documentElement).appendChild(s);
  }

  // Cliques tratados num só ouvinte, na fase de captura: pega também botões de
  // uma versão anterior do Fio ainda na página, e só a versão atual responde.
  // A mensagem do último botão direito (ou do "⋯" dela): o item do menu só entra num menu que abrir logo
  // depois, e acompanha esta mensagem.
  const MENU_JANELA = 1500;
  let lastRight = { channel: null, ts: null, at: 0 };
  function onClick(ev) {
    if (window.__FIO !== API) return;
    if (cliqueNoPlacar(ev) || cliqueNoTrilho(ev) || cliqueNoHistorico(ev)) return;
    const t = ev.target && ev.target.closest && ev.target.closest("." + BTN + ", .fio-menu-item");
    if (!t) return;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    if (t.classList.contains(BTN)) {
      const msg = t.closest(MSG_SEL) || t.parentElement;
      enqueue(channelOf(msg), tsOf(msg), "botao");
    } else {
      enqueue(lastRight.channel, lastRight.ts, "menu");
      lastRight = { channel: null, ts: null, at: 0 };
      try { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); } catch (e) {}
    }
  }
  function marcarMensagem(ev) {
    const msg = ev.target && ev.target.closest && ev.target.closest(MSG_SEL);
    lastRight = msg ? { channel: channelOf(msg), ts: tsOf(msg), at: Date.now() } : { channel: null, ts: null, at: 0 };
  }
  function onContext(ev) {
    if (window.__FIO !== API) return;
    if (listaDoPlacar && !listaDoPlacar.contains(ev.target)) fecharPlacar();
    marcarMensagem(ev);
  }
  // clique comum: num menu aberto fora de uma mensagem (o do espaço de trabalho) o item não entra
  function onPointer(ev) {
    if (window.__FIO !== API || ev.button === 2) return;
    if (listaDoPlacar && !listaDoPlacar.contains(ev.target) && !(botaoDoPlacar && botaoDoPlacar.contains(ev.target))) fecharPlacar();
    if (ev.target && ev.target.closest && ev.target.closest(".fio-menu-item")) return;
    marcarMensagem(ev);
  }

  function addMenuItem(menu) {
    try {
      const old = menu.querySelector(".fio-menu-item");
      if (old && old.dataset.fioV === String(V)) return;
      if (old) old.remove();
      const item = document.createElement("div");
      item.className = "fio-menu-item";
      item.dataset.fioV = String(V);
      item.setAttribute("role", "menuitem");
      item.textContent = "✦  " + TXT.seguir;
      menu.insertBefore(item, menu.firstChild);
    } catch (e) {}
  }

  let obs = null;
  function start() {
    if (API.iniciado || window.__FIO !== API) return;
    if (!document.documentElement) {
      // injetado antes de a página existir (o Slack recarregou): espera o documento
      document.addEventListener("DOMContentLoaded", () => { try { start(); } catch (e) {} }, { once: true });
      return;
    }
    style();
    try { scan(document); } catch (e) {}
    obs = new MutationObserver((muts) => {
      if (window.__FIO !== API) return obs.disconnect();
      placarNoLugar(); // o Slack redesenhou a barra: o placar volta
      for (const mu of muts)
        for (const n of mu.addedNodes) {
          if (n.nodeType !== 1) continue;
          scan(n);
          // menu de botão direito (ou do "⋯") de uma mensagem: entra como primeiro item
          const menu = n.matches && n.matches("[role='menu']") ? n
            : n.querySelector && n.querySelector("[role='menu']");
          if (menu && lastRight.channel && Date.now() - lastRight.at < MENU_JANELA) addMenuItem(menu);
        }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
    document.addEventListener("contextmenu", onContext, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", teclaNoHistorico, true);
    document.addEventListener("keydown", teclaDesfazer, true);
    document.addEventListener("pointerup", setaApagada, true);
    document.addEventListener("mouseup", mouseNoHistorico, true);
    document.addEventListener("focusin", focoNaTela, true);
    abaChave = chaveDoHistorico();
    if (typeof navigation !== "undefined") navigation.addEventListener("currententrychange", mudouHistorico);
    window.addEventListener("resize", mudouTamanho);
    API.iniciado = true;
  }
  // uma versão nova do agente entra no lugar desta: solta os ouvintes, senão esta versão inteira (com os caches)
  // fica presa na página do Slack até ela recarregar, e cada clique passa por todas
  function parar() {
    try { if (obs) obs.disconnect(); } catch (e) {}
    try {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("contextmenu", onContext, true);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", teclaNoHistorico, true);
      document.removeEventListener("keydown", teclaDesfazer, true);
      document.removeEventListener("pointerup", setaApagada, true);
      document.removeEventListener("mouseup", mouseNoHistorico, true);
      document.removeEventListener("focusin", focoNaTela, true);
      if (typeof navigation !== "undefined") navigation.removeEventListener("currententrychange", mudouHistorico);
      window.removeEventListener("resize", mudouTamanho);
    } catch (e) {}
    trocandoVersao = true;
    try { placar(null); } catch (e) {}
    convCache = null; usersCache = null;
  }

  // ---- o placar: o que espera você, um botão por assunto, na barra do topo ----
  // O app conta, traduz e manda pronto (ui/js/placar.js). O que chega vale por 90 s e ele renova a cada 30: com o
  // Fio fechado, o placar some em vez de mostrar um número velho.
  const PLACAR = "fio-placar", LISTA = "fio-lista", PLACAR_VALE = 90 * 1000, BUSCA_MIN = 200;
  let placarDados = null, placarAte = 0, placarTempo = null, placarTentou = 0, placarSessao = "";
  let botaoDoPlacar = null, listaDoPlacar = null, placarAberto = ""; // a caixa com um botão por assunto; o assunto aberto
  // O ✓ de uma linha: ela sai daqui na hora, e o Fio confirma ao mandar a conta nova. Sem confirmação (o Fio não
  // conseguiu guardar), ela volta. "assunto|item" -> até quando esperar; o último pode ser desfeito
  const FEITO_ESPERA = 12 * 1000, DESFAZER_VALE = 9 * 1000;
  let marcados = {}, desfazivel = null, ultimaLinha = null, desfazTempo = null, marcouEm = 0;   // ultimaLinha: o Ctrl+Z vale enquanto a lista está aberta
  const idDaLinha = (tipo, k) => tipo + "|" + k;
  function semMarcados() {
    const quantos = {}, listas = placarDados.listas.map((x) => {
      const itens = x.itens.filter((i) => !(marcados[idDaLinha(x.tipo, i.k)] > Date.now()));
      quantos[x.tipo] = (x.n || x.itens.length) - (x.itens.length - itens.length);
      return { ...x, itens, n: quantos[x.tipo] };
    }).filter((x) => x.n > 0);
    const partes = placarDados.partes.map((p) => {
      const n = p.tipo in quantos ? quantos[p.tipo] : p.n;
      return n === p.n ? p : { ...p, txt: p.txt.replace(p.n, n), ...(n === 1 && p.um), n };
    }).filter((p) => p.n > 0);
    return { ...placarDados, partes, listas };
  }
  function marcarLinha({ tipo, k, pronto }) {
    // a linha de baixo sobe para o lugar desta: o segundo clique de um clique duplo não é para ela
    if (Date.now() - marcouEm < 400) return;
    marcouEm = Date.now();
    marcados[idDaLinha(tipo, k)] = Date.now() + FEITO_ESPERA;
    desfazivel = ultimaLinha = { tipo, k, pronto };
    clearTimeout(desfazTempo);
    desfazTempo = setTimeout(() => { desfazivel = null; try { if (placarDados) pintarPlacar(); } catch (e) {} }, DESFAZER_VALE);
    pedirAoFio({ acao: "feito", tipo, k });
    pintarPlacar();
  }
  function desfazerLinha() {
    const { tipo, k } = desfazivel || ultimaLinha || {};
    if (!k) return;
    clearTimeout(desfazTempo);
    desfazivel = ultimaLinha = null;
    delete marcados[idDaLinha(tipo, k)];
    pedirAoFio({ acao: "desfazer", tipo, k });
    pintarPlacar();
  }
  // a ponte põe esta função na página
  function pedirAoFio(pedido) {
    try { window.__fioPedido(JSON.stringify(pedido)); } catch (e) {}
  }
  // sem innerHTML: o Slack pode recusar HTML em texto, e aqui entra texto das mensagens
  function no(tag, cls, dentro) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (typeof dentro === "string") e.textContent = dentro;
    else for (const f of dentro || []) e.appendChild(f);
    return e;
  }
  const DESENHOS = {
    fio: ["M3 13C3 5 13 11 13 3", "M3 13h.01M13 3h.01"],
    responder: ["M6.5 4 2.5 8l4 4", "M3 8h6.5a4 4 0 0 1 4 4v.5"],
    atrasadas: ["M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z", "M8 4.8v3.4l2.2 1.4"],
    hoje: ["M3 3h10v10H3z", "m5.7 8.1 1.7 1.7 3-3.4"],
    ok: ["M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z", "m5.3 8.2 1.9 1.9 3.6-4"],
    rotinas: ["M3 7.2V6.3A2.3 2.3 0 0 1 5.3 4h7.2", "m10.5 2 2 2-2 2", "M13 8.8v.9a2.3 2.3 0 0 1-2.3 2.3H3.5", "m5.5 14-2-2 2-2"],
  };
  function desenho(nome, lado) {
    const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
    for (const [k, v] of [["viewBox", "0 0 16 16"], ["width", lado || 14], ["height", lado || 14], ["fill", "none"], ["stroke", "currentColor"],
      ["stroke-width", "1.5"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"]]) s.setAttribute(k, v);
    (DESENHOS[nome] || DESENHOS.hoje).forEach((d, i) => {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", d);
      if (nome === "fio" && i) p.setAttribute("stroke-width", "4.5"); // as duas pontas do fio
      s.appendChild(p);
    });
    return s;
  }
  function placar(dados, sessao) {
    placarDados = dados || null;
    const ainda = new Set(((dados || {}).listas || []).flatMap((x) => x.itens.map((i) => idDaLinha(x.tipo, i.k))));
    for (const id of Object.keys(marcados)) if (!ainda.has(id) || marcados[id] < Date.now()) delete marcados[id];
    placarAte = Date.now() + PLACAR_VALE;
    clearTimeout(placarTempo);
    if (placarDados) placarTempo = setTimeout(() => { try { placar(null); } catch (e) {} }, PLACAR_VALE);
    pintarPlacar();
    try { pintarTrilho(); } catch (e) {}
    // o Slack recarregou, ou o Fio abriu, com ele já nesta aba
    try { if (placarDados && !telaAberta && !semAba && naAba() && !abaAlheia.has(chaveDoHistorico())) entrarNaAba(0); } catch (e) {}
    // o Fio reabriu ou a conexão caiu e voltou: a tela aberta pede para ser ligada de novo
    if (sessao && sessao !== placarSessao) {
      placarSessao = sessao;
      if (telaAberta) avisarTela();
    }
    return !!botaoDoPlacar;
  }
  function placarNoLugar() {
    if (telaAberta) telaNoLugar();
    const la = (b) => !!b && b.isConnected;
    if (!placarDados || (la(botaoDoPlacar) && la(botaoDoTrilho)) || Date.now() - placarTentou < 400) return;
    placarTentou = Date.now();
    try { if (!la(botaoDoPlacar)) pintarPlacar(); } catch (e) {}
    try { pintarTrilho(); } catch (e) {}
  }
  function pintarPlacar() {
    if (!placarDados) {
      fecharPlacar();
      if (botaoDoPlacar) botaoDoPlacar.remove();
      botaoDoPlacar = null;
      return;
    }
    // entre o botão do Slackbot e os controles da direita; noutra versão da barra, no fim dela
    const barra = document.querySelector(".p-ia4_top_nav__right_container") || document.querySelector("[data-qa='top-nav']");
    if (!barra) return;
    style();
    const b = botaoDoPlacar || (botaoDoPlacar = no("div", PLACAR));
    if (b.parentElement !== barra) {
      b.setAttribute("role", "group");
      b.setAttribute("aria-label", "Fio");
      barra.insertBefore(b, barra.children.length > 1 ? barra.lastElementChild : null);
    }
    const { partes, vazio, dica, abrir } = semMarcados(), marca = JSON.stringify([partes, vazio, dica, abrir]);
    if (b.dataset.fioMarca !== marca) {
      b.dataset.fioMarca = marca;
      b.classList.toggle("fio-vazio", !partes.length);
      b.title = dica;
      const casa = no("button", "fio-casa", [desenho("fio", 16)]);
      casa.type = "button";
      casa.title = abrir;
      casa.setAttribute("aria-label", abrir);
      b.replaceChildren(casa, ...(partes.length ? partes : [{ tipo: "", txt: vazio }]).map((p) => {
        const e = no("button", "fio-parte", !p.c ? [no("span", "fio-txt", p.txt)]
          : [desenho(p.tipo), no("span", "fio-n", String(p.n)), no("span", "fio-txt", p.c)]);
        e.type = "button";
        e.dataset.tipo = p.tipo || "";
        e.setAttribute("aria-label", p.txt);
        e.setAttribute("aria-haspopup", "dialog");
        return e;
      }));
      marcarAberto();
      marcarCasa();
    }
    // a barra tem a cor do tema do Slack de cada um: a do placar é a dos botões ao lado
    const vizinho = [...document.querySelectorAll("[data-qa='top-nav'] button")].find((x) => !b.contains(x));
    if (vizinho) {
      b.style.color = getComputedStyle(vizinho).color;
      const [r, g, z] = (b.style.color.match(/[\d.]+/g) || [255, 255, 255]).map(Number);
      b.classList.toggle("fio-claro", r * 0.299 + g * 0.587 + z * 0.114 < 128); // letra escura = barra clara
    }
    caberPlacar();
    if (listaDoPlacar) pintarLista();
  }
  // na barra do Slack, a busca cede lugar ao que cresce à direita. As palavras só ficam enquanto ela continuar
  // legível; senão, só o desenho e o número de cada assunto
  function caberPlacar() {
    const b = botaoDoPlacar, busca = document.querySelector(".p-ia4_top_nav__middle_container"), barra = b && b.parentElement;
    if (!barra) return;
    b.classList.remove("fio-curto");
    b.classList.toggle("fio-curto", busca ? busca.offsetWidth < BUSCA_MIN || barra.getBoundingClientRect().right > innerWidth : innerWidth < 1100);
  }
  function mudouTamanho() {
    try {
      caberPlacar();
      if (listaDoPlacar) pintarLista();
      if (botaoDoTrilho) caberTrilho();
      if (telaAberta) medirTela();
    } catch (e) {}
  }
  function marcarCasa() {
    const casa = botaoDoPlacar && botaoDoPlacar.querySelector(".fio-casa");
    if (!casa) return;
    casa.setAttribute("aria-pressed", String(telaAberta));
    casa.toggleAttribute("data-pronta", telaPronta);
  }
  function marcarAberto() {
    for (const e of botaoDoPlacar.querySelectorAll(".fio-parte"))
      e.setAttribute("aria-expanded", String(!!listaDoPlacar && e.dataset.tipo === placarAberto));
  }
  function linhaDaLista(i, tipo) {
    const cara = no("span", "fio-cara", [desenho(tipo, 18)]);
    if (/^https:\/\//.test(i.foto || "")) {
      const f = no("img", "");
      f.alt = "";
      f.addEventListener("error", () => cara.replaceChildren(desenho(tipo, 18)));
      f.src = i.foto;
      cara.replaceChildren(f);
    }
    const corpo = no("span", "fio-corpo", [no("span", "fio-t", i.t)]);
    if (i.d) corpo.appendChild(no("span", "fio-d", i.d));
    const b = no("button", "fio-ir", [cara, corpo, no("span", "fio-q" + (i.tarde ? " fio-tarde" : ""), i.q || "")]);
    b.type = "button";
    b.dataset.fioK = "ir|" + idDaLinha(tipo, i.k);
    b._pedido = { k: i.k, channel: i.channel, thread: i.thread, msg: i.msg };
    if (!i.ok) return no("div", "fio-item", [b]);
    const ok = no("button", "fio-ok", [desenho("ok", 20)]);
    ok.type = "button";
    ok.title = i.ok;
    ok.setAttribute("aria-label", i.ok + ": " + i.t);
    ok.dataset.fioK = "ok|" + idDaLinha(tipo, i.k);
    ok._marca = { tipo, k: i.k, pronto: i.pronto };
    return no("div", "fio-item", [b, ok]);
  }
  // Cada assunto abre a sua lista, embaixo do botão dele.
  function pintarLista() {
    const l = listaDoPlacar, { listas, nada, abrir, titulo, desfazer, pronto } = semMarcados();
    const x = listas.find((x) => (x.tipo || "") === placarAberto), volta = desfazivel && desfazivel.tipo === placarAberto ? desfazivel : null;
    // o que estava aqui foi resolvido; o último ainda espera o Desfazer
    if (!x && placarAberto && !volta) return fecharPlacar(l.contains(document.activeElement));
    const nome = (x || placarDados.listas.find((y) => y.tipo === placarAberto) || {}).titulo || l.getAttribute("aria-label") || titulo;
    const marca = JSON.stringify([x, nome, nada, abrir, volta]);
    l.classList.toggle("fio-escuro", document.body.classList.contains("sk-client-theme--dark"));
    if (l.dataset.fioMarca !== marca) {
      l.dataset.fioMarca = marca;
      l.dataset.tipo = placarAberto;
      l.setAttribute("aria-label", nome);
      const fim = no("button", "fio-abrir", abrir);
      fim.type = "button";
      fim._pedido = { k: (x && x.ir) || "" };
      const rolou = l.scrollTop, foco = l.contains(document.activeElement) && document.activeElement;
      const aviso = volta && no("div", "fio-feito", [no("span", "", volta.pronto), no("button", "fio-volta", desfazer)]);
      if (aviso) {
        aviso.setAttribute("role", "status");
        aviso.lastChild.type = "button";
      }
      l.replaceChildren(no("div", "fio-topo", [no("div", "fio-tit", [...(placarAberto ? [desenho(placarAberto, 16)] : []), no("span", "", nome),
        ...(x ? [no("span", "fio-n", String(x.n))] : [])]), fim]),
        ...(x ? x.itens.map((i) => linhaDaLista(i, x.tipo)) : [no("p", "", placarAberto ? pronto : nada)]),
        ...(x && x.mais ? [no("div", "fio-mais", x.mais)] : []), ...(aviso ? [aviso] : []));
      // a conta muda com a lista aberta: quem estava lendo continua no mesmo lugar
      l.scrollTop = rolou;
      if (foco) ([...l.querySelectorAll("[data-fio-k]")].find((e) => e.dataset.fioK === foco.dataset.fioK) || l.querySelector(".fio-volta, .fio-ir, .fio-abrir")).focus({ preventScroll: true });
    }
    const r = (botaoDoPlacar.querySelector(`[data-tipo="${placarAberto}"]`) || botaoDoPlacar).getBoundingClientRect();
    l.style.top = Math.round(r.bottom + 8) + "px";
    l.style.left = Math.round(Math.max(8, Math.min(r.left, document.documentElement.clientWidth - l.offsetWidth - 8))) + "px";
  }
  function abrirPlacar(tipo, teclado) {
    fecharPlacar();
    placarAberto = tipo;
    listaDoPlacar = no("div", "");
    listaDoPlacar.id = LISTA;
    listaDoPlacar.setAttribute("role", "dialog");
    document.body.appendChild(listaDoPlacar);
    document.addEventListener("keydown", teclaNoPlacar, true);
    pintarLista();
    marcarAberto();
    if (teclado) listaDoPlacar.querySelector(".fio-ir, button").focus({ preventScroll: true });
  }
  function fecharPlacar(voltaFoco) {
    if (!listaDoPlacar) return;
    listaDoPlacar.remove();
    listaDoPlacar = null;
    clearTimeout(desfazTempo);
    desfazivel = ultimaLinha = null;
    document.removeEventListener("keydown", teclaNoPlacar, true);
    if (!botaoDoPlacar) return;
    marcarAberto();
    if (voltaFoco) (botaoDoPlacar.querySelector(`[data-tipo="${placarAberto}"]`) || botaoDoPlacar.querySelector("button")).focus();
  }
  function teclaNoPlacar(ev) {
    if (ev.key !== "Escape") return;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    fecharPlacar(true);
  }
  function cliqueNoPlacar(ev) {
    const alvo = ev.target, botao = botaoDoPlacar && botaoDoPlacar.contains(alvo);
    if (!botao && !(listaDoPlacar && listaDoPlacar.contains(alvo))) return false;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    if (botao) {
      const p = alvo.closest(".fio-parte"), tipo = p ? p.dataset.tipo : "";
      // o desenho do Fio abre sempre a tela: numa janela baixa, o botão da esquerda não aparece
      if (!p) abrirTela();
      // o mesmo assunto fecha; outro abre a lista dele
      else if (listaDoPlacar && tipo === placarAberto) fecharPlacar();
      else abrirPlacar(tipo, !ev.detail);
    } else {
      const linha = alvo.closest(".fio-item"), b = alvo.closest("button") || (linha && linha.querySelector(".fio-ir"));
      if (b && b._marca) marcarLinha(b._marca);
      else if (b && b.classList.contains("fio-volta")) desfazerLinha();
      else if (b) {
        fecharPlacar();
        // a conversa abre no Slack, e o resto na tela do Fio
        const { k, channel } = b._pedido;
        if (channel) pedirAoFio(b._pedido);
        else abrirTela(k);
      }
    }
    return true;
  }

  // ---- a tela do Fio, no lugar das conversas ----
  // Um quadro vazio por cima da área de trabalho: o app escreve a página nele (fio/tela.py), num mundo de scripts à
  // parte. Nada do Slack é desmontado: qualquer outro ícone, ou uma conversa que abre, mostra o Slack como estava.
  const TRILHO = "fio-trilho", TELA = "fio-tela";
  let botaoDoTrilho = null, quadro = null, telaAberta = false, telaOnde = "", telaItem = "", telaTempo = null, telaLetra = "";
  let telaArea = null, telaObs = null, telaPronta = false;
  function pintarTrilho() {
    if (!placarDados) return tirarTela();
    marcarCasa();
    const lista = document.querySelector(".p-tab_rail [role='tablist']") || document.querySelector(".p-tab_rail");
    if (!lista) return;
    if (!botaoDoTrilho) {
      botaoDoTrilho = no("button", "c-button-unstyled p-tab_rail__button c-tabs__tab c-tabs__tab--full_width " + TRILHO,
        [no("span", "c-tabs__tab_content", [no("div", "p-tab_rail__button__icon", [desenho("fio", 20)]), no("div", "p-tab_rail__button__label", "Fio")])]);
      botaoDoTrilho.type = "button";
      botaoDoTrilho.setAttribute("role", "tab");
      botaoDoTrilho.setAttribute("aria-label", "Fio");
    }
    // o Slack refaz os itens dele em volta do botão: o "order" do estilo o mantém no fim aos olhos, e aqui, para o teclado
    if (!botaoDoTrilho.isConnected || (lista.lastElementChild !== botaoDoTrilho && document.activeElement !== botaoDoTrilho)) {
      style();
      lista.appendChild(botaoDoTrilho);
    }
    for (const c of ["p-tab_rail__button--active", "c-tabs__tab--active"]) botaoDoTrilho.classList.toggle(c, telaAberta);
    botaoDoTrilho.setAttribute("aria-selected", String(telaAberta));
    botaoDoTrilho.toggleAttribute("data-pronta", telaPronta);
    caberTrilho();
  }
  // numa janela baixa ele cobriria os botões do pé da barra: aí some, e a tela abre pela barra do topo
  function caberTrilho() {
    const pe = document.querySelector(".p-control_strip"), b = botaoDoTrilho;
    b.classList.remove("fio-sem-lugar");
    b.classList.toggle("fio-sem-lugar", b.getBoundingClientRect().bottom > (pe ? pe.getBoundingClientRect().top : innerHeight));
  }
  function cliqueNoTrilho(ev) {
    const b = ev.target && ev.target.closest && ev.target.closest(".p-tab_rail__button, ." + TRILHO);
    if (!b) return false;
    if (b !== botaoDoTrilho) { if (!telaNativa) fecharTela(); return false; }
    ev.stopImmediatePropagation();
    ev.preventDefault();
    abrirTela();
    return true;
  }
  // k: a pendência que a tela mostra; sem ela, a tela abre onde estava
  // marca e passo: quem abriu foi o voltar ou o avançar, para onde ela já tinha estado
  function abrirTela(k, marca, passo) {
    fecharPlacar();
    clearTimeout(telaTempo);
    telaItem = k || "";
    let trocar = null;
    if (!telaAberta || (telaNativa && !abaPedida && !naAba())) { // já aberta: vale por onde entrou
      const ja = !semAba && naAba(), visita = marca ? marca.visita : String(Date.now());
      trocar = ja ? null : trocaDeAba();
      telaNativa = ja || !!trocar;
      telaVinda = telaNativa ? null : { chave: chaveDoHistorico(), marca: marca || null, visita };
      telaSaida = null;
      telaEntrada = { fioVisita: visita, fioPasso: String(passo || 0), fioItem: telaItem ? "1" : "" };
      if (ja) { abaAlheia.delete(chaveDoHistorico()); abaVisitas.set(chaveDoHistorico(), visita); }
    }
    telaAberta = true;
    telaPronta = false;
    telaOnde = location.href;
    style();
    document.documentElement.setAttribute("data-fio-tela", "");
    const nova = !quadro || !quadro.isConnected;
    if (nova) {
      quadro = document.createElement("iframe");
      quadro.id = quadro.name = TELA;
      quadro.title = "Fio";
      quadro.srcdoc = "<!doctype html><html><head></head><body></body></html>";
      quadro.addEventListener("load", () => { try { vestirTela(); } catch (e) {} avisarTela(); }, { once: true });
      // logo depois da área do Slack, e não no fim: o que ele abre depois (busca, menus, janelas) fica por cima
      const area = document.querySelector(".p-client_container");
      if (area) area.after(quadro); else document.body.appendChild(quadro);
    }
    medirTela();
    pintarTrilho();
    if (!nova) { contarVisita(); avisarTela(); }
    quadro.focus({ preventScroll: true });
    if (trocar) pedirAba(trocar);
  }
  function fecharTela() {
    if (!telaAberta) return;
    clearTimeout(telaTempo);
    telaAberta = telaNativa = false;
    saiuDaTela();
    document.documentElement.removeAttribute("data-fio-tela");
    if (telaObs) telaObs.disconnect();
    telaObs = telaArea = null;
    if (quadro) quadro.blur();
    if (botaoDoTrilho) pintarTrilho();
    pedirAoFio({ acao: "tela", aberta: false });
  }
  // ---- a tela é uma aba do próprio Slack ----
  // O Slack tem uma aba que não aparece na barra (a do Agentforce). O botão Fio entra nela pela função que os outros
  // ícones usam no clique: vira um passo do histórico dele, e as setas, o teclado, o mouse e o ícone aceso são os do
  // Slack. A tela cobre essa aba enquanto ele estiver nela. Se um dia ela não abrir, vale o jeito de baixo, sem ela.
  const ABA = "agents", ABA_TELA = "Agents", ABA_ESPERA = 2500, ABA_VALE = 30 * 1000;
  let telaNativa = false, semAba = false, abaPedida = 0, abaTempo = null, abaChave = null, abaPulos = 0, trocandoVersao = false;
  const abaVisitas = new Map(), abaAlheia = new Set();   // o ponto do histórico -> a visita; os que o Slack abriu para ele
  function naAba() {
    const s = window.history.state;   // aqui `history` é o do Fio (as mensagens de uma conversa)
    if (!s || !s.isIA4 || s.activeTab !== ABA) return false;
    const dela = Object.keys(s.state || {}).find((k) => k.endsWith(ABA + "::primary")), v = dela && s.state[dela];
    return !v || v.viewType === ABA_TELA;
  }
  // a função do clique é a mesma em quase todos os ícones: vale a que mais se repete
  function trocaDeAba() {
    const s = window.history.state, lista = document.querySelector(".p-tab_rail [role='tablist']");
    if (semAba || !s || !s.isIA4 || !lista) return null;
    const vezes = new Map(), k = Object.keys(lista).find((x) => x.startsWith("__reactFiber$"));
    for (let f = k && lista[k], n = 0; f && n < 14 && !vezes.size; n++, f = f.return) {
      const abas = f.memoizedProps && f.memoizedProps.tabs;
      if (Array.isArray(abas)) for (const a of abas) if (a && typeof a.onClick === "function") vezes.set(a.onClick, (vezes.get(a.onClick) || 0) + 1);
    }
    const [fn, n] = [...vezes].sort((a, b) => b[1] - a[1])[0] || [];
    return n > 1 ? fn : null;
  }
  function pedirAba(trocar) {
    abaPedida = Date.now();
    clearTimeout(abaTempo);
    abaTempo = setTimeout(abaNaoVeio, ABA_ESPERA);
    try { Promise.resolve(trocar(ABA)).catch(() => {}); } catch (e) {}
  }
  function abaNaoVeio() {
    if (window.__FIO !== API) return;
    if (naAba()) return entrarNaAba(0, true);
    semAba = true;
    if (!telaAberta || !telaNativa) return;
    telaNativa = false;
    telaOnde = location.href;
    telaVinda = { chave: chaveDoHistorico(), marca: null, visita: telaEntrada.fioVisita };
  }
  // o Slack mudou de lugar: a tela aparece quando ele chega na aba e sai quando ele vai embora dela
  function mudouDeAba(tipo) {
    const pontos = pontosDoHistorico(), chave = chaveDoHistorico(), de = pontos.indexOf(abaChave);
    const passo = tipo === "traverse" && de >= 0 ? Math.sign(pontos.indexOf(chave) - de) : 0, pedida = Date.now() - abaPedida < ABA_VALE;
    abaChave = chave;
    if (!naAba()) { abaPulos = 0; if (telaAberta && telaNativa && !abaPedida) sairDaAba(); return; }
    if (tipo === "push" && !pedida && !telaAberta) abaAlheia.add(chave);
    if (abaAlheia.has(chave)) return;
    if (placarDados) entrarNaAba(passo, pedida);
    else if (passo) pularAba(passo);
  }
  function entrarNaAba(passo, pedida) {
    const chave = chaveDoHistorico(), visita = pedida ? telaEntrada.fioVisita : abaVisitas.get(chave) || chave;
    clearTimeout(abaTempo);
    abaPedida = 0;
    semAba = false;
    abaVisitas.set(chave, visita);
    if (!telaAberta) return abrirTela("", { visita }, passo);
    telaNativa = true;
    telaVinda = null;
    if (telaEntrada.fioVisita === visita) return;
    telaEntrada = { fioVisita: visita, fioPasso: String(passo || 0), fioItem: "" };
    contarVisita();
  }
  // espera o Slack desenhar o lugar novo (o ícone dele acende), para a aba de baixo não piscar
  function sairDaAba() {
    const ate = Date.now() + 500, ver = () => {
      if (!telaAberta || !telaNativa || naAba()) return;
      if (Date.now() > ate || document.querySelector(".p-tab_rail__button--active:not(." + TRILHO + ")")) return fecharTela();
      telaTempo = setTimeout(ver, 16);
    };
    clearTimeout(telaTempo);
    ver();
  }
  // sem o Fio, a aba dele não tem o que mostrar: o Slack segue para o ponto seguinte
  function pularAba(passo) {
    const pontos = pontosDoHistorico(), i = pontos.indexOf(chaveDoHistorico());
    if (abaPulos++ < 4) window.history.go(pontos[i + passo] ? passo : -passo);
  }
  // o Slack põe o foco na página que acabou de abrir, que está embaixo da tela
  function focoNaTela(ev) {
    if (window.__FIO === API && telaAberta && telaNativa && quadro && ev.target.closest && ev.target.closest(".p-client_workspace__layout")) quadro.focus({ preventScroll: true });
  }
  // ---- e, sem essa aba, o voltar e o avançar do Slack passam pela tela do Fio ----
  // Aí a tela não é uma página do Slack, e o histórico dele não sabe dela (nada é gravado lá). O Fio lembra entre quais
  // dois pontos ela ficou, pela chave de cada um: {antes, depois}. Voltando de `depois`, ou avançando de `antes`, ela
  // abre; dali, voltar vai para `antes` e avançar para `depois`. Sem marca neste ponto, o clique é todo do Slack.
  // Dentro da tela, cada aba ou página é um passo dela (ui/js/dentro.js): as setas perguntam lá antes de sair. Cada vez
  // que ela abre é uma visita, e a marca guarda qual foi, para a volta cair no lugar certo.
  let telaVinda = null, telaSaida = null, telaMarcas = [], telaEntrada = {};
  function naPagina(nome) {
    const doc = quadro && quadro.contentDocument;
    return !!doc && !doc.dispatchEvent(new Event(nome, { cancelable: true }));
  }
  function contarVisita() { Object.assign(quadro.contentDocument.documentElement.dataset, telaEntrada); naPagina("fio-visita"); }
  const SAIDA_VALE = 3000;
  function pontosDoHistorico() { return typeof navigation === "undefined" ? [] : navigation.entries().map((e) => e.key); }
  function chaveDoHistorico() { return typeof navigation === "undefined" || !navigation.currentEntry ? null : navigation.currentEntry.key; }
  // a tela saiu: o ponto em que o Slack está agora, ou o que ele abrir logo depois, é o `depois` dela
  function saiuDaTela() {
    const v = telaVinda;
    telaVinda = null;
    if (!v || !v.chave || v.semMarca) return;
    const agora = chaveDoHistorico(), m = { antes: v.chave === agora ? null : v.chave, depois: agora, visita: v.visita };
    telaSaida = { m, de: v.chave, ate: Date.now() + SAIDA_VALE };
    telaMarcas = telaMarcas.filter((x) => x.depois && x.depois !== agora).concat([m]).slice(-40);
  }
  // o Slack às vezes abre a conversa em dois passos (o canal, depois a thread): vale o último
  function mudouHistorico(ev) {
    if (window.__FIO !== API) return;
    try { mudouDeAba(ev.navigationType); } catch (e) {}
    if (ev.navigationType === "push") telaMarcas = telaMarcas.filter((x) => x.depois);   // outro caminho: não há mais o que avançar
    if (!telaSaida) return;
    if (Date.now() > telaSaida.ate || ev.navigationType === "traverse") { telaSaida = null; return; }
    const agora = chaveDoHistorico();
    if (agora !== telaSaida.de) Object.assign(telaSaida.m, { antes: telaSaida.de, depois: agora });
  }
  // passo: -1 volta, 1 avança. true: o Fio cuidou; false: o Slack segue como sempre; null: também, com a tela na aba dele
  function passoNoHistorico(passo) {
    if (telaAberta && naPagina(passo < 0 ? "fio-voltar" : "fio-avancar")) return true;
    if (telaAberta && telaNativa) return null;
    const aqui = chaveDoHistorico(), pontos = pontosDoHistorico();
    if (!aqui || !placarDados) return false;
    telaSaida = null;
    if (!telaAberta) {
      const m = telaMarcas.filter((x) => (passo < 0 ? x.depois === aqui : x.antes === aqui && (!x.depois || pontos.includes(x.depois)))).pop();
      if (!m) return false;
      abrirTela("", m, passo);
      return true;
    }
    const v = telaVinda || {}, alvo = v.marca ? (passo < 0 ? v.marca.antes : v.marca.depois) : passo < 0 ? aqui : null;
    if (passo > 0 && !alvo && !pontos[pontos.indexOf(aqui) + 1]) return true;   // não há nada adiante: fica onde está
    // saiu voltando: o avançar daqui traz a tela de novo
    if (passo < 0 && !v.marca && v.visita) telaMarcas = telaMarcas.filter((x) => x.depois).concat([{ antes: aqui, depois: null, visita: v.visita }]);
    v.semMarca = true;
    const salto = alvo ? pontos.indexOf(alvo) - pontos.indexOf(aqui) : passo;
    if (!salto || (alvo && !pontos.includes(alvo)) || !pontos[pontos.indexOf(aqui) + salto]) { fecharTela(); return true; }
    // o Slack troca a página por baixo e a tela sai quando ela chega (telaNoLugar); com o mesmo endereço, logo depois
    clearTimeout(telaTempo);
    telaTempo = setTimeout(() => { try { fecharTela(); } catch (e) {} }, 350);
    if (salto === passo) return false;
    window.history.go(salto);   // aqui `history` é o do Fio (as mensagens de uma conversa)
    return true;
  }
  function tratarPasso(ev, passo) {
    if (window.__FIO !== API) return false;
    const cuidou = passoNoHistorico(passo), seta = document.querySelector(`[data-qa='history_${passo < 0 ? "back" : "forward"}_button']`);
    // a tecla e o botão do mouse caíram dentro da tela: valem como o clique na seta do Slack
    if (cuidou === null && seta && /^(key|mouse)/.test(ev.type)) seta.click();
    else if (!cuidou) return false;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    return true;
  }
  function cliqueNoHistorico(ev) {
    const b = ev.target && ev.target.closest && ev.target.closest("[data-qa='history_back_button'],[data-qa='history_forward_button']");
    return !!b && tratarPasso(ev, b.getAttribute("data-qa") === "history_back_button" ? -1 : 1);
  }
  // Alt+← e Alt+→ (⌘[ e ⌘] no Mac) e os botões do lado do mouse fazem o mesmo que os do topo
  function teclaNoHistorico(ev) {
    if (ev.shiftKey || ev.ctrlKey) return;
    const mac = /^Mac/.test(navigator.platform), tecla = mac ? { "[": -1, "]": 1 } : { ArrowLeft: -1, ArrowRight: 1 };
    if ((mac ? ev.metaKey && !ev.altKey : ev.altKey && !ev.metaKey) && tecla[ev.key]) tratarPasso(ev, tecla[ev.key]);
  }
  // a seta apagada (o Slack não tem para onde voltar) não dá clique, mas a tela pode ter
  function setaApagada(ev) { const b = ev.target && ev.target.closest && ev.target.closest("[data-qa^='history_']"); if (b && b.disabled) cliqueNoHistorico(ev); }
  // Ctrl+Z, fora de um campo de texto: com a lista do topo aberta, o último ✓ dela; senão, a última ação da tela
  function teclaDesfazer(ev) {
    if (window.__FIO !== API || !/^z$/i.test(ev.key) || !(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey) return;
    if (listaDoPlacar && ultimaLinha) desfazerLinha();
    else if (!telaAberta || (ev.target.closest && ev.target.closest("input,textarea,[contenteditable]")) || !naPagina("fio-desfazer")) return;
    ev.stopImmediatePropagation();
    ev.preventDefault();
  }
  function mouseNoHistorico(ev) { if (ev.button === 3 || ev.button === 4) tratarPasso(ev, ev.button === 3 ? -1 : 1); }
  function tirarTela() {
    const b = botaoDoTrilho, sobra = telaAberta && telaNativa && !trocandoVersao && naAba();
    botaoDoTrilho = null;
    if (b) b.remove();
    fecharTela();
    if (quadro) quadro.remove();
    quadro = null;
    if (sobra) pularAba(-1);
  }
  // o app monta a página (ou só manda o que mudou) e mostra; as cores são as do Slack de cada um
  function avisarTela() {
    const c = getComputedStyle(document.querySelector(".p-view_contents--primary") || document.body);
    if (quadro) quadro.style.background = c.backgroundColor;
    pedirAoFio({ acao: "tela", aberta: true, k: telaItem, escuro: document.body.classList.contains("sk-client-theme--dark"),
                 fundo: c.backgroundColor, texto: c.color, letra: !!telaLetra });
    telaItem = "";
  }
  function vestirTela() {
    const doc = quadro.contentDocument, letra = doc.createElement("style"), aviso = doc.createElement("p");
    letra.textContent = (telaLetra = letraDoSlack()) + "@keyframes fio-surge{to{opacity:1}}"
      + "body>p:only-child{margin:0;padding:40px;font:15px/22px Slack-Lato,sans-serif;color:#8d8d8f;opacity:0;animation:fio-surge .2s 3s forwards}";
    doc.head.appendChild(letra);
    aviso.textContent = TXT.semTela;
    doc.body.appendChild(aviso);
    // com o foco na tela, o clique fecha a lista do topo e os atalhos do Slack (Ctrl+K) continuam valendo
    doc.addEventListener("pointerdown", () => { if (window.__FIO === API) fecharPlacar(); }, true);
    doc.addEventListener("mouseup", mouseNoHistorico, true);
    doc.addEventListener("keydown", (ev) => { if (listaDoPlacar && ultimaLinha) teclaDesfazer(ev); }, true);
    contarVisita();
    doc.addEventListener("keydown", (ev) => {
      const campo = ev.target && ev.target.matches && ev.target.matches("input,textarea,select,[contenteditable]");
      if (window.__FIO !== API || ev.defaultPrevented || !(ev.ctrlKey || ev.metaKey || ev.altKey) || /^(Control|Meta|Alt|Shift)$/.test(ev.key)
          || /^[acvxyz]$/i.test(ev.key) || (campo && !/^k$/i.test(ev.key))) return;
      const { key, code, keyCode, which, ctrlKey, metaKey, altKey, shiftKey } = ev;
      const copia = new KeyboardEvent("keydown", { key, code, keyCode, which, ctrlKey, metaKey, altKey, shiftKey, bubbles: true, cancelable: true });
      if (!document.body.dispatchEvent(copia)) ev.preventDefault();
    });
  }
  // A letra do Slack não vale dentro do quadro, e ele a põe por código (não há regra para copiar): a tela usa os
  // mesmos arquivos, que ele já baixou. Se mudarem de nome, fica a letra do Fio.
  function letraDoSlack() {
    const pesos = { regular: "400", bold: "700", black: "900", italic: "400;font-style:italic", "italic-bold": "700;font-style:italic" }, tem = {};
    const baixados = performance.getEntriesByType("resource").map((e) => e.name);
    for (const u of [...document.querySelectorAll("link[rel='preload'][as='font']")].map((l) => l.href).concat(baixados)) {
      const m = /^https?:[^"\\]+\/lato-\d+-lato-(regular|bold|black|italic-bold|italic)-\w+\.woff2$/.exec(u);
      if (m) tem[m[1]] = `@font-face{font-family:"Slack-Lato";font-weight:${pesos[m[1]]};src:url("${u}") format("woff2")}`;
    }
    return tem.regular && tem.bold && /^"?Slack-Lato/.test(getComputedStyle(document.body).fontFamily) ? Object.values(tem).join("") : "";
  }
  function medirTela() {
    const area = document.querySelector(".p-client_workspace__layout"), m = (s) => (document.querySelector(s) || { getBoundingClientRect: () => ({}) }).getBoundingClientRect();
    let r = area && area.getBoundingClientRect();
    if (!r || !r.width || !r.height) {
      const left = m(".p-tab_rail").right || 0, top = m("[data-qa='top-nav'], .p-ia4_top_nav").bottom || 0;
      r = { left, top, width: innerWidth - left, height: innerHeight - top };
    }
    Object.assign(quadro.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px",
                                  borderRadius: area ? getComputedStyle(area).borderRadius : "" });
    if (area === telaArea && telaObs) return;
    if (telaObs) telaObs.disconnect();
    telaArea = area;
    telaObs = new ResizeObserver(() => { try { if (telaAberta) medirTela(); } catch (e) {} });
    telaObs.observe(area || document.documentElement);
  }
  // o Slack foi para outra conversa (busca, aviso, atalho): a tela sai da frente. Chamada a cada mudança da página
  function telaNoLugar() {
    if (telaNativa) {
      if (!quadro || !quadro.isConnected) abrirTela();
      else if (telaArea && !telaArea.isConnected) medirTela();
    } else if (location.href !== telaOnde || !quadro || !quadro.isConnected) fecharTela();
    else if (telaArea && !telaArea.isConnected) medirTela();
  }
  // o que o app pede: "sair", quando uma conversa está abrindo (a tela só sai quando ela chega, sem mostrar a anterior
  // no meio); "nova", quando a página que está no quadro é de outra versão ou de outro idioma; "abrir", no clique de um
  // aviso; e "pronta", quando o Claude respondeu e a tela já não está aberta
  function tela(acao, valor) {
    if (acao === "abrir" && placarDados) abrirTela(valor);
    if (acao === "pronta" && !telaAberta && botaoDoTrilho) { telaPronta = true; pintarTrilho(); }
    if (!telaAberta) return;
    if (acao === "sair") {
      if (telaNativa) return;   // ela sai quando o Slack for para a conversa
      clearTimeout(telaTempo);
      telaTempo = setTimeout(() => { try { fecharTela(); } catch (e) {} }, valor && location.href.includes("/" + valor) ? 350 : 3000);
    } else if (acao === "nova") {
      quadro.remove();
      abrirTela(valor);
    }
  }

  // ---- aviso discreto na própria página ----
  function toast(txt) {
    try {
      const t = document.createElement("div");
      t.className = "fio-toast";
      t.textContent = "✦ " + txt;
      document.body.appendChild(t);
      setTimeout(() => (t.style.opacity = 0), 1800);
      setTimeout(() => t.remove(), 2200);
    } catch (e) {}
  }


  // ======================================================================
  // chat completo (v9): qualquer conversa, com arquivos, reações e threads
  // ======================================================================
  // <@U123> vira <@U123|Nome> (e <#C1> vira <#C1|nome>): a janela desenha a menção com o nome
  function rotular(t) {
    return canais(String(t || "")
      .replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id) => "<@" + id + "|" + (userCache[id] || id) + ">"));
  }
  // canal citado sem nome (o Slack grava "<#C…|>", e os apps "<#C…>"): o nome vem da sua lista de conversas,
  // do conversations.info (guardado por 10 min, como o das favoritas) ou de uma conversa acompanhada
  function nomeCanal(id) {
    const c = (convCache && convCache[id]) || (infoCache[id] || {}).c;
    return (c && c.name && !c.is_im && !c.is_mpim ? c.name : "") || String(chanCache[id] || "").replace(/^#/, "");
  }
  // (e o grupo de pessoas citado sem nome, "<!subteam^S…>", ganha o "@devs" dele; a data, "<!date^…|18 de dez>",
  // fica como o texto dela)
  function canais(t) {
    return String(t || "").replace(/<#([CG][A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, n) =>
      "<#" + id + "|" + (n || nomeCanal(id) || "canal") + ">")
      .replace(/<!subteam\^([A-Z0-9]+)\|?>/g, (x, id) => (gruposCache[id] ? "<!subteam^" + id + "|" + gruposCache[id] + ">" : x))
      .replace(/<!date\^[^|>]*\|([^>]*)>/g, "$1");
  }
  const gruposCache = {}; // id do grupo de pessoas -> "@devs"
  let gruposAt = 0;
  async function resolverCanais(textos) {
    const ids = new Set();
    for (const t of textos) for (const mm of String(t || "").matchAll(/<#([CG][A-Z0-9]+)\|?>/g)) ids.add(mm[1]);
    // grupo desconhecido: a lista dos grupos, no máximo uma vez por hora (deu certo ou não)
    if (Date.now() - gruposAt > 3600e3 &&
        textos.some((t) => [...String(t || "").matchAll(/<!subteam\^([A-Z0-9]+)\|?>/g)].some((mm) => !gruposCache[mm[1]]))) {
      gruposAt = Date.now();
      try {
        const r = await api("usergroups.list", {});
        for (const g of (r.ok && r.usergroups) || []) if (g.id && g.handle) gruposCache[g.id] = "@" + g.handle;
      } catch (e) {}
    }
    let n = 0;
    for (const id of ids) {
      const i = infoCache[id];
      if (nomeCanal(id) || (i && Date.now() - i.at < 10 * 60 * 1000) || n++ >= 5) continue;
      let r = null;
      try { r = await api("conversations.info", { channel: id }); } catch (e) {}
      infoCache[id] = { c: r && r.ok ? r.channel : (i && i.c) || null, at: Date.now() };
    }
  }
  // marcação do Slack em texto corrido (o aviso de sistema vai para a tela como texto simples)
  function simples(t) {
    return rotular(t).replace(/<([@#]?)[^|>]*\|([^>]*)>/g, (_, s, n) => s + n).replace(/<([^>]*)>/g, "$1")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  }
  function arquivoInfo(f) {
    if (!f || f.mode === "tombstone" || f.mode === "hidden_by_limit")
      return { id: (f && f.id) || null, oculto: true, nome: "arquivo indisponível" };
    const thumb = f.thumb_480 || f.thumb_360 || f.thumb_160 || null;
    const img = /^image\//.test(f.mimetype || "") && !!thumb;
    // o tipo vai para a tela: só um nome curto de tipo (um app pode mandar qualquer texto no filetype)
    const tipo = String(f.filetype || "").toLowerCase();
    return {
      id: f.id, nome: f.title || f.name || "arquivo", arquivo: f.name || null, tipo: /^[a-z0-9_+-]{1,16}$/.test(tipo) ? tipo : "",
      mime: f.mimetype || "", tamanho: f.size || 0, imagem: img, thumb: img ? thumb : null,
      // para ampliar: uma versão maior (abaixo do limite de 3 MB de imagem())
      grande: img ? f.thumb_1024 || f.thumb_960 || f.thumb_720 || null : null,
      largura: f.thumb_480_w || f.thumb_360_w || f.original_w || null,
      altura: f.thumb_480_h || f.thumb_360_h || f.original_h || null,
      url: f.url_private_download || f.url_private || null, permalink: f.permalink || null,
    };
  }
  const SISTEMA = {
    channel_join: "entrou no canal", group_join: "entrou no canal", channel_leave: "saiu do canal",
    group_leave: "saiu do canal", channel_topic: "mudou o tema", group_topic: "mudou o tema",
    channel_purpose: "mudou a descrição", group_purpose: "mudou a descrição", channel_name: "mudou o nome do canal",
    group_name: "mudou o nome do canal", pinned_item: "fixou uma mensagem", channel_archive: "arquivou o canal",
    group_archive: "arquivou o canal", channel_unarchive: "desarquivou o canal", group_unarchive: "desarquivou o canal",
    channel_convert_to_private: "tornou o canal privado", channel_convert_to_public: "tornou o canal público",
    reminder_add: "criou um lembrete", huddle_thread: "fez uma chamada",
  };
  async function fmtChat(brutas) {
    const cfg = meCache || (meCache = readConfig());
    const ids = new Set(), textos = brutas.map((x) => textOf(x));
    brutas.forEach((x, i) => {
      if (x.user) ids.add(x.user);
      for (const u of x.reply_users || []) ids.add(u);
      for (const r of x.reactions || []) for (const u of (r.users || []).slice(0, 6)) ids.add(u);
      for (const mm of textos[i].matchAll(/<@([UW][A-Z0-9]+)/g)) ids.add(mm[1]);
    });
    await resolveUsers([...ids]);
    await resolverCanais(textos);
    return brutas.map((x) => {
      const bp = x.bot_profile || {};
      const bot = !!(x.bot_id || x.subtype === "bot_message");
      const nomeBot = x.username || bp.name || "app";
      const anonimo = bot && !x.user;
      const base = {
        ts: x.ts, user: x.user || null,
        userName: anonimo ? nomeBot : (userCache[x.user] || nomeBot),
        avatar: anonimo ? ((bp.icons || {}).image_72 || (x.icons || {}).image_72 || null) : (avatarCache[x.user] || null),
        eu: !!(cfg.userId && x.user === cfg.userId), bot,
      };
      if (SISTEMA[x.subtype]) {
        // o tema, a descrição ou o nome novo vão junto ("mudou o tema para “Sprint 12”"); a chamada (huddle)
        // tem a conversa dela na thread
        const novo = /_topic$/.test(x.subtype) ? x.topic : /_purpose$/.test(x.subtype) ? x.purpose
          : /_name$/.test(x.subtype) ? x.name : "";
        const v = corta(simples(novo), 120);
        return { ...base, sistema: SISTEMA[x.subtype] + (v ? " para “" + v + "”" : ""), text: "",
                 respostas: x.reply_count || 0, thread_ts: x.thread_ts || null };
      }
      // apagada: o Slack põe o Slackbot como autor; quem escreveu não se sabe, então vai sem nome
      if (x.subtype === "tombstone" || x.subtype === "message_deleted")
        return { ...base, user: null, userName: "", avatar: null, eu: false, bot: false, sistema: "mensagem apagada",
                 text: "", respostas: x.reply_count || 0, thread_ts: x.thread_ts || null };
      return {
        ...base,
        text: rotular(corpo(x)),   // app só com blocos: o texto deles, não a reserva "This content can't be displayed."
        anexos: (x.attachments || []).map((a) => ({
          // de app: o pré-texto e os campos ("Responsável: @Ana") também; o fallback só quando não há mais nada
          titulo: a.title || a.author_name || null,
          texto: rotular([a.pretext, a.text || textoBlocos(a.blocks) ||
                          (a.title || a.author_name || RESERVA.test(a.fallback || "") ? "" : a.fallback)]
            .concat((a.fields || []).map((f) => f && [f.title, f.value].filter(Boolean).join(": "))).filter(Boolean).join("\n")),
          link: a.title_link || a.from_url || null, servico: a.service_name || null,
          imagem: a.thumb_url || null,
        })).filter((a) => a.titulo || a.texto),
        arquivos: (x.files || []).map(arquivoInfo),
        reacoes: (x.reactions || []).map((r) => ({
          nome: r.name, n: r.count || (r.users || []).length, eu: (r.users || []).includes(cfg.userId),
          quem: (r.users || []).slice(0, 6).map((u) => userCache[u] || u),
        })),
        editada: !!x.edited, thread_ts: x.thread_ts || null, respostas: x.reply_count || 0,
        quemRespondeu: (x.reply_users || []).slice(0, 4).map((u) => ({ nome: userCache[u] || u, avatar: avatarCache[u] || null })),
        ultimaResposta: x.latest_reply || null, broadcast: x.subtype === "thread_broadcast",
      };
    });
  }
  // Uma conversa (ou uma thread) para o chat do Fio. Só leitura.
  //  - sem antesDe: as últimas `limite` mensagens (e o "sobre" da conversa)
  //  - com antesDe: as anteriores (rolar para cima)
  //  - thread: a raiz e as últimas 200 respostas
  const threadLonga = {}; // "canal:thread" -> de onde começam as últimas respostas (para não ler tudo a cada 6 s)
  async function chat(channel, threadTs, limite, antesDe, leve) {
    let brutas, mais = false, info = null;
    if (threadTs) {
      const k = channel + ":" + threadTs;
      const r = await threadToda(channel, threadTs, 200, threadLonga[k]);
      if (!r.ok) return { ok: false, error: r.error };
      if (r.cortada && r.respostas.length) threadLonga[k] = r.respostas[0].ts;
      else delete threadLonga[k];
      brutas = (r.raiz ? [r.raiz] : []).concat(r.respostas);
    } else {
      const r = await api("conversations.history", {
        channel, limit: limite || 50, latest: tsSlack(antesDe), inclusive: antesDe ? "false" : null,
      });
      if (!r.ok) return { ok: false, error: r.error };
      brutas = (r.messages || []).slice().reverse();
      mais = !!r.has_more;
      if (!antesDe && !leve) {
        try { const i = await api("conversations.info", { channel }); if (i.ok) info = i.channel; } catch (e) {}
      }
    }
    brutas = brutas.filter((x) => x && x.type === "message" &&
      !["message_changed", "message_replied", "bot_add", "bot_remove"].includes(x.subtype));
    const mensagens = await fmtChat(brutas);
    let sobre = null;
    if (info) {
      let pessoa = null;
      if (info.is_im && info.user) pessoa = { id: info.user, nome: (await resolveUsers([info.user]))[0], avatar: avatarCache[info.user] || null };
      sobre = {
        tema: rotular((info.topic || {}).value || ""), descricao: rotular((info.purpose || {}).value || ""),
        membros: info.num_members || null, lido: info.last_read || null, arquivado: !!info.is_archived,
        privado: !!info.is_private, dm: !!info.is_im, grupo: !!info.is_mpim, criado: info.created || null, pessoa,
      };
    }
    return { ok: true, channel, thread_ts: threadTs || null, mensagens, mais, sobre };
  }
  async function reagir(channel, ts, nome, tirar) {
    const r = await api(tirar ? "reactions.remove" : "reactions.add", { channel, timestamp: ts, name: nome });
    if (r.ok || r.error === "already_reacted" || r.error === "no_reaction") return { ok: true };
    return { ok: false, error: r.error };
  }
  async function editar(channel, ts, texto) {
    // sem lista, blocks vazio: sem ele o Slack mantém os blocos antigos (o texto que os outros veem) e só troca o text
    const r = await comBlocos("chat.update", { channel, ts }, texto, { blocks: "[]" });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  async function apagar(channel, ts) {
    const r = await api("chat.delete", { channel, ts });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  async function marcarLida(channel, ts) {
    const r = await api("conversations.mark", { channel, ts });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  // miniatura de imagem (arquivos do Slack só abrem com a sua sessão): vira data URL
  async function imagem(url, maxBytes) {
    try {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) return { ok: false, error: "http " + r.status };
      const b = await r.blob();
      if (b.size > (maxBytes || 3e6)) return { ok: false, error: "grande" };
      const d = await new Promise((ok, erro) => {
        const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = erro; fr.readAsDataURL(b);
      });
      return { ok: true, dataUrl: d };
    } catch (e) {
      return { ok: false, error: corta(e, 120) };
    }
  }
  // envio de arquivos: endereço de envio por arquivo, bytes (de preferência direto do app), concluir
  async function upPedir(nome, tamanho) {
    const r = await api("files.getUploadURLExternal", { filename: nome, length: String(tamanho) });
    return r.ok ? { ok: true, url: r.upload_url, id: r.file_id } : { ok: false, error: r.error };
  }
  async function upConcluir(arquivos, channel, threadTs, texto) {
    const { text, blocks } = comListas(texto);   // com initial_comment, o Slack ignora os blocos
    const r = await api("files.completeUploadExternal", {
      files: JSON.stringify(arquivos), channel_id: channel, thread_ts: threadTs || null,
      ...(blocks ? { blocks } : { initial_comment: text || null }),
    });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  const upPartes = {};
  function upParte(id, b64) { (upPartes[id] = upPartes[id] || []).push(b64); return upPartes[id].length; }
  async function upSubir(id, url, mime) {
    const partes = upPartes[id] || [];
    delete upPartes[id];
    const bytes = partes.map((p) => Uint8Array.from(atob(p), (c) => c.charCodeAt(0)));
    try {
      const r = await fetch(url, { method: "POST", body: new Blob(bytes, { type: mime || "application/octet-stream" }),
                                   credentials: "include" });
      return { ok: r.ok, status: r.status };
    } catch (e) {
      return { ok: false, error: corta(e, 120) };
    }
  }
  // Os ajustes da sua barra lateral do Slack (o que cada seção mostra, a ordem, o que está recolhido) e as
  // conversas com estrela. É o que o próprio Slack lê ao abrir; aqui, a cada 5 min. Só leitura.
  let lateralCache = null, lateralAt = 0, emojiCache = null, emojiAt = 0;
  async function ajustesDaLateral() {
    if (lateralCache && Date.now() - lateralAt < 5 * 60 * 1000) return lateralCache;
    let r = null;
    try { r = await api("client.userBoot", {}); } catch (e) {}
    if (!r || !r.ok) return lateralCache; // sem resposta, fica com o que já sabia
    const le = (t) => { try { return JSON.parse(t || "{}") || {}; } catch (e) { return {}; } };
    const p = r.prefs || {}, canais = le(p.all_notifications_prefs).channels || {}, porSecao = le(p.channel_sections);
    lateralAt = Date.now();
    return (lateralCache = {
      porSecao, geral: p.sidebar_behavior || "", ordem: p.channel_sort || "default",
      escondeMudas: !!p.hide_muted_channels_from_sidebar, conexoes: p.should_show_connect_section !== false,
      estrelas: (r.starred || []).map((x) => (typeof x === "string" ? x : x && (x.channel || x.id))).filter((x) => /^[CDG][A-Z0-9]+$/.test(x || "")),
      mudas: new Set([...Object.keys(canais).filter((id) => canais[id] && canais[id].muted), ...String(p.muted_channels || "").split(",").filter(Boolean)]),
      usaPrioridade: p.channel_sort === "priority" || Object.values(porSecao).some((s) => s && s.sort === "priority"),
    });
  }
  // o que a seção mostra: "tudo", "nao_lidas", "mencoes" ou "ativas" (sem as paradas há mais de 30 dias)
  function mostraNaSecao(tipo, aj) {
    if (!aj) return "tudo";
    const direta = tipo === "direct_messages", nomes = { all: "tudo", hid: "nao_lidas", mentions: direta ? "nao_lidas" : "mencoes", active: "ativas" };
    const geral = { hide_read_channels: "nao_lidas", show_mentions_only: nomes.mentions, hide_inactive_channels: "ativas" };
    if (aj.geral !== "hide_read_channels_unless_starred") return geral[aj.geral] || "tudo";
    const seu = (aj.s || {}).sidebar;                          // "Personalizado por seção"
    return nomes[seu] || (/^(today|d7|d30)$/.test(seu) ? "ativas" : ["standard", "stars"].includes(tipo) ? "ativas" : "nao_lidas");
  }
  function ordemDaSecao(tipo, aj) {
    const nomes = { default: "nome", priority: "prioridade", recent: "recente", recent_dms: tipo === "direct_messages" ? "recente" : "nome" };
    return aj ? nomes[(aj.s || {}).sort] || nomes[aj.ordem] || "nome" : "nome";
  }
  // o emoji próprio do espaço vira a imagem dele; o nome que não existe na lista é um emoji comum
  async function imagemDoEmoji(nome) {
    if (!emojiCache || (!(nome in emojiCache) && Date.now() - emojiAt > 60 * 60 * 1000)) {
      const r = await emojis();
      if (r.ok) { emojiCache = r.emoji; emojiAt = Date.now(); }
    }
    let v = (emojiCache || {})[nome];
    for (let i = 0; i < 3 && /^alias:/.test(v || ""); i++) { nome = v.slice(6); v = emojiCache[nome]; }
    return { nome, imagem: /^https:/.test(v || "") ? v : null };
  }
  // as seções da sua barra lateral do Slack, na ordem em que aparecem lá
  async function secoes() {
    const r = await api("users.channelSections.list", {});
    if (!r.ok) return { ok: false, error: r.error };
    const aj = await ajustesDaLateral(), lista = [];
    for (const s of r.channel_sections || []) {
      const d = aj && { ...aj, s: aj.porSecao[s.channel_section_id] || {} }, x = {
        id: s.channel_section_id, nome: s.name || "", tipo: s.type, emoji: s.emoji || null,
        ids: (s.channel_ids_page && s.channel_ids_page.channel_ids) || [], prox: s.next_channel_section_id || null,
        mostra: mostraNaSecao(s.type, d), ordem: ordemDaSecao(s.type, d), recolhida: !!d && String(d.s.c) === "1",
      };
      if (s.type === "stars" && aj) x.ids = [...new Set(x.ids.concat(aj.estrelas))];
      if (s.type === "slack_connect" && aj && !aj.conexoes) x.fora = true;
      if (aj && aj.escondeMudas) x.sem_mudas = true;
      if (s.emoji && s.type === "standard") {
        try { const e = await imagemDoEmoji(String(s.emoji).replace(/^:|:$/g, "")); x.emoji = e.nome; if (e.imagem) x.imagem = e.imagem; } catch (e) {}
      }
      lista.push(x);
    }
    const porId = {}; lista.forEach((s) => (porId[s.id] = s));
    const alvos = new Set(lista.map((s) => s.prox).filter(Boolean));
    let cab = lista.find((s) => !alvos.has(s.id));
    const ord = [], vis = new Set();
    while (cab && !vis.has(cab.id)) { ord.push(cab); vis.add(cab.id); cab = porId[cab.prox]; }
    for (const s of lista) if (!vis.has(s.id)) ord.push(s);
    return { ok: true, ajustes: !!aj, secoes: ord.map(({ prox, ...s }) => s) };
  }
  // pessoas do espaço (para @menção ao escrever)
  let usersCache = null, usersAt = 0;
  async function usuarios() {
    if (usersCache && Date.now() - usersAt < 3600e3) return { ok: true, usuarios: usersCache };
    const out = [];
    let cursor = "";
    for (let i = 0; i < 10; i++) {
      const r = await api("users.list", { limit: 200, cursor: cursor || null });
      // uma página que falha (5xx, limite) não troca a lista boa por uma vazia ou cortada: a próxima releitura tenta
      if (!r.ok) return { ok: false, error: r.error };
      for (const u of r.members || []) {
        const p = u.profile || {};
        const nome = u.real_name || p.real_name || p.display_name || u.name || u.id;
        if (!userCache[u.id] || userCache[u.id] === u.id) userCache[u.id] = nome; // o id no lugar do nome era uma falha
        if (!avatarCache[u.id]) avatarCache[u.id] = p.image_72 || p.image_48 || null;
        apelido(u.id, u);
        if (u.deleted || u.is_bot || u.id === "USLACKBOT") continue;
        out.push({ id: u.id, nome, apelido: p.display_name || u.name || "", avatar: p.image_48 || p.image_72 || null });
      }
      cursor = r.response_metadata && r.response_metadata.next_cursor;
      if (!cursor) break;
    }
    usersCache = out; usersAt = Date.now();
    return { ok: true, usuarios: out };
  }
  // ---- agenda: o app Google Calendar do Slack ----
  // A tela inicial dele mostra um dia por vez, com o seletor de data em cima. Para ver um dia, o Fio escolhe a data ali,
  // como a pessoa faria: não escreve em conversa nenhuma nem mexe em evento.
  const DATA_AGENDA = "calendar_agenda_datepicker";
  let canalAgenda = null, vezAgenda = Promise.resolve();
  const barraAgenda = (v) => ((v && v.blocks) || []).find((b) => (b.elements || []).some((e) => e.action_id === DATA_AGENDA));
  // o dia do cabeçalho é a meia-noite no fuso da agenda: 12 h depois ainda é o mesmo dia no fuso do computador
  const diaAgenda = (blocos) => +((JSON.stringify(blocos || []).match(/<!date\^(\d+)\^\{date/) || [])[1] || 0) + 43200;
  async function telaAgenda(canal) {
    const r = await api("conversations.info", { channel: canal, return_app_home: true });
    return r.ok ? { ok: true, v: r.home_view || null } : { ok: false, error: r.error };
  }
  // a direta com o app, entre as suas
  async function acharAgenda() {
    const diretas = [];
    let cursor = "";
    for (let i = 0; i < 5; i++) {
      const r = await api("users.conversations", { types: "im", limit: 200, exclude_archived: "true", cursor: cursor || null });
      if (!r.ok) return { ok: false, error: r.error };
      diretas.push(...(r.channels || []).filter((c) => c.is_im && c.user));
      cursor = r.response_metadata && r.response_metadata.next_cursor;
      if (!cursor) break;
    }
    if (diretas.filter((c) => !userCache[c.user]).length > 8) { try { await usuarios(); } catch (e) {} }
    const nomes = await resolveUsers(diretas.map((c) => c.user));
    const c = diretas.find((x, i) => ehApp[x.user] && /^google (calendar|agenda)$/i.test(String(nomes[i]).trim()));
    return { ok: true, canal: c ? c.id : null };
  }
  async function escolherDiaAgenda(canal, v, dia, mostra) {
    const barra = barraAgenda(v), agora = Date.now();
    const r = await api("blocks.actions", {
      service_id: v.bot_id, service_team_id: v.app_installed_team_id, client_token: "web-" + agora,
      actions: JSON.stringify([{ type: "datepicker", action_id: DATA_AGENDA, block_id: barra.block_id, selected_date: dia,
                                 action_ts: (agora / 1000).toFixed(6) }]),
      container: JSON.stringify({ type: "view", view_id: v.id }), state: JSON.stringify(v.state || { values: {} }),
    });
    if (!r.ok) return null;
    for (let i = 0; i < 12; i++) {   // o app responde em menos de um segundo; no máximo, uns 6
      await new Promise((ok) => setTimeout(ok, 400));
      const t = await telaAgenda(canal);
      if (t.ok && barraAgenda(t.v) && t.v.hash !== v.hash && mostra(t.v.blocks)) return t.v;
    }
    return null;
  }
  const textoBloco = (b) => (b.text ? (typeof b.text === "string" ? b.text : b.text.text) || "" : "");
  function itensAgenda(blocos) {
    const out = [];
    for (const b of blocos || []) {
      if (b.type === "section" && out.length && /^\*Going\?\*/.test(textoBloco(b))) {   // na mensagem, a sua resposta vem à parte
        out[out.length - 1].texto += "\n" + textoBloco(b);
      } else if (b.type === "section" && textoBloco(b)) {
        const resposta = /RSVP_([A-Z_]+)$/.exec((b.accessory || {}).action_id || "");
        out.push({ texto: textoBloco(b).slice(0, 2000), resposta: resposta ? resposta[1] : null, entrar: null });
      } else if (b.type === "actions" && out.length) {   // "Join Google Meet" vem no bloco de baixo
        const sala = (b.elements || []).find((e) => e.url && /_join\b/.test(String(e.action_id || "").split(":")[0]));
        if (sala) out[out.length - 1].entrar = sala.url;
      }
    }
    return out;
  }
  // a mensagem "Today" que o app manda de manhã: serve enquanto a tela dele não pode mostrar hoje
  async function mensagemAgenda(canal, de, mostra) {
    const r = await api("conversations.history", { channel: canal, oldest: de, limit: 20 });
    const m = (r.ok ? r.messages || [] : []).find((x) => (x.attachments || []).length && mostra([x.text, x.blocks]));
    return m ? m.attachments.flatMap((a) => (a.blocks ? itensAgenda(a.blocks) : [{ texto: String(a.text || ""), resposta: null, entrar: null }])) : null;
  }
  // de/ate: os limites do dia em segundos. clique: a pessoa pediu este dia; sozinho, o Fio só cuida de hoje
  async function agenda_({ canal, dia, de, ate, hoje, clique }) {
    canal = canalAgenda || canal || null;
    let t = canal ? await telaAgenda(canal) : null;
    if (t && !t.ok && t.error !== "channel_not_found") return t;
    if (!t || !t.ok || !barraAgenda(t.v)) {
      const achado = await acharAgenda();
      if (!achado.ok) return achado;
      if (achado.canal && achado.canal !== canal) t = await telaAgenda(achado.canal);
      canal = achado.canal;
      if (canal && !t.ok) return t;
      // sem o app nas suas diretas, ou sem a sua conta do Google ligada a ele
      if (!canal || !barraAgenda(t.v)) { canalAgenda = null; return { ok: true, ausente: true, canal }; }
    }
    canalAgenda = canal;
    const mostra = (blocos) => { const d = diaAgenda(blocos); return d >= de && d < ate; };
    // a tela do app aberta no Slack: sozinho, o Fio não troca o dia que a pessoa escolheu ali
    const aberta = !document.hidden && new RegExp("/client/[^/]+/" + canal + "\\b").test(location.pathname);
    let v = t.v, nova = null;
    if (clique || !aberta) nova = await escolherDiaAgenda(canal, v, dia, mostra);
    if (nova && dia !== hoje) escolherDiaAgenda(canal, nova, hoje, () => true).catch(() => {});   // e deixa a tela dele em hoje
    v = nova || v;
    if (mostra(v.blocks) && (nova || aberta || !clique)) return { ok: true, canal, itens: itensAgenda(v.blocks) };
    if (clique) return { ok: false, error: "sem_resposta" };
    return { ok: true, canal, ocupada: true, itens: await mensagemAgenda(canal, de, mostra) };
  }
  function agenda(o) {   // uma por vez: a tela do app é uma só
    const p = vezAgenda.then(() => agenda_(o || {}));
    vezAgenda = p.catch(() => {});
    return p;
  }

  // emojis próprios do espaço: nome -> endereço da imagem (ou "alias:outro")
  async function emojis() {
    const r = await api("emoji.list", {});
    return r.ok ? { ok: true, emoji: r.emoji || {} } : { ok: false, error: r.error };
  }

  // mapeia ids -> nomes (para trocar <@U...> no texto)
  async function names(ids) {
    const r = await resolveUsers(ids);
    const map = {};
    ids.forEach((id, i) => (map[id] = r[i]));
    return map;
  }

  const API = {
    v: V, me, history, threadOf, mentions, channelName, drainPending, names,
    recentes, post, pessoas, meusTextos, textosDe, anterior, ler, ultimas, pessoa, dmCom,
    buscar, minhasEm, agendar, agendadas, desagendar,
    chat, reagir, editar, apagar, marcarLida, imagem, upPedir, upConcluir, upParte, upSubir,
    secoes, usuarios, emojis, placar, tela, agenda, rotulos,
    iniciado: false, // o ✦ e o item do menu já estão ligados na página
    _iniciar: () => { try { start(); } catch (e) {} return API.iniciado; }, // a ponte liga se ainda não ligou
    _enqueue: enqueue, // para testes
    _alvo: (el) => ({ channel: channelOf(el), ts: tsOf(el) }), // diagnóstico
    _parar: parar, // a versão seguinte solta esta
  };
  try { if (window.__FIO && window.__FIO._parar) window.__FIO._parar(); } catch (e) {}
  window.__FIO = API;
  try { start(); } catch (e) {}
})();
