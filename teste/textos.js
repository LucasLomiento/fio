// Os textos da janela que passam pelo tradutor (ui/js/idioma.js), um por chave, em JSON. Sem rede e sem janela.
//   node teste/textos.js   → {"Meu dia": "ui/js/lateral.js:12", …}
const fs = require("fs"), path = require("path");
const RAIZ = path.join(__dirname, ".."), chaves = {};
const norma = s => s.replace(/\s+/g, " ").trim();

// i está logo depois do ` de abertura; devolve onde o texto acaba e as partes fixas dele
function lerTexto(s, i) {
  const partes = [""];
  for (; s[i] !== "`"; i++) {
    if (s[i] === undefined) throw Error("texto sem fim");
    if (s[i] === "\\") partes[partes.length - 1] += { n: "\n", t: "\t" }[s[++i]] ?? s[i];
    else if (s[i] === "$" && s[i + 1] === "{") { i = pularValor(s, i + 2); partes.push(""); }
    else partes[partes.length - 1] += s[i];
  }
  return { fim: i, partes };
}
function pularValor(s, i) {
  for (let nivel = 0; ; i++) {
    const c = s[i];
    if (c === undefined) throw Error("valor sem fim");
    if (c === "`") i = lerTexto(s, i + 1).fim;
    else if (c === "'" || c === '"') { while (s[++i] !== c) if (s[i] === "\\") i++; }
    else if (c === "/" && /[(,=:[!&|?{;]\s*$/.test(s.slice(Math.max(0, i - 8), i))) {   // expressão regular
      for (let classe = false; s[++i] !== "/" || classe;) { if (s[i] === "\\") i++; else if (s[i] === "[") classe = true; else if (s[i] === "]") classe = false; }
    }
    else if (c === "{") nivel++;
    else if (c === "}" && !nivel--) return i;
  }
}

for (const nome of fs.readdirSync(path.join(RAIZ, "ui/js")).filter(n => n.endsWith(".js"))) {
  const src = fs.readFileSync(path.join(RAIZ, "ui/js", nome), "utf8").replace(/^\s*\/\/.*$/gm, "");
  for (const m of src.matchAll(/(?<![\w$.])T`/g)) {
    const { partes } = lerTexto(src, m.index + 2);
    chaves[norma(partes.reduce((o, p, i) => `${o}{${i - 1}}${p}`))] ||= `ui/js/${nome}:${src.slice(0, m.index).split("\n").length}`;
  }
}
const html = fs.readFileSync(path.join(RAIZ, "ui/index.html"), "utf8").replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->|^[\s\S]*<body>/g, "");
for (const m of html.matchAll(/(?:title|aria-label|placeholder)="([^"]+)"|>([^<>]+)</g)) {
  const c = norma(m[1] || m[2] || "");
  if (/\p{L}{2}/u.test(c)) chaves[c] ||= "ui/index.html";
}
// o que o agente manda pronto do Slack ("entrou no canal")
const agente = fs.readFileSync(path.join(RAIZ, "fio/pagejs/agent.js"), "utf8");
for (const m of agente.match(/const SISTEMA = \{([\s\S]*?)\};/)[1].matchAll(/: "([^"]+)"/g)) chaves[m[1]] ||= "fio/pagejs/agent.js";
for (const m of agente.matchAll(/sistema: "([^"]+)"/g)) chaves[m[1]] ||= "fio/pagejs/agent.js";
console.log(JSON.stringify(chaves));
