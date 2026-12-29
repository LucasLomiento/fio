// O Python é o único dono dos dados e da ponte. A página tem um só canal de saída.
const {app, BrowserWindow, dialog, ipcMain, Menu} = require('electron');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const readline = require('node:readline');
const pagina = pathToFileURL(path.resolve(__dirname, '../ui/index.html')).href;
const [perfil, titulo, fundo] = process.argv.slice(-3);
app.setPath('userData', perfil);
app.setName('Fio');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('class', process.env.FIO_APP_ID || 'io.writechoice.fio');
// campos de data e hora em dd/mm/aaaa e 24 h, mesmo com o sistema em inglês
app.commandLine.appendSwitch('lang', 'pt-BR');
const linhas = readline.createInterface({input: process.stdin});
let manter = false, saindo = false;
app.on('before-quit', () => { saindo = true; });
linhas.on('close', () => app.quit());
app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const [width,height] = (process.env.FIO_SIZE || '1280x820').split('x').map(Number);
  const win = new BrowserWindow({
    // sem moldura só nos compositores que arrumam as janelas sozinhos (fio/sistema.py, moldura)
    title: titulo, width, height, minWidth: 720, minHeight: 480, frame: process.env.FIO_MOLDURA === '1', show: false,
    backgroundColor: fundo,
    webPreferences: {preload: path.join(__dirname,'preload.cjs'), sandbox: true,
      nodeIntegration: false, contextIsolation: true, spellcheck: false}
  });
  // Fechar a janela preserva a página e os rascunhos. Sair pelo menu ou
  // perder o processo principal deve sempre encerrar o Electron.
  win.on('close', event => {
    if(!manter || saindo) return;
    event.preventDefault();
    win.hide();
  });
  win.on('hide', () => process.stdout.write('janela:oculta\n'));
  win.on('show', () => process.stdout.write('janela:visivel\n'));
  // minimizada, o chat aberto não relê o Slack a cada 6 s (não é ir para a bandeja). O foco também conta como
  // volta: em alguns desktops do Linux o 'restore' não chega.
  win.on('minimize', () => process.stdout.write('janela:minimizada\n'));
  win.on('restore', () => process.stdout.write('janela:restaurada\n'));
  win.on('focus', () => process.stdout.write('janela:restaurada\n'));
  const web = win.webContents;
  web.setWindowOpenHandler(() => ({action:'deny'}));
  // A prévia recarrega o próprio HTML quando o código muda.
  web.on('will-navigate', (e, url) => {
    if((e.url || url) !== pagina) e.preventDefault();
  });
  web.on('will-attach-webview', e => e.preventDefault());
  web.on('page-title-updated', e => e.preventDefault());
  web.session.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  web.session.on('will-download', e => e.preventDefault());
  web.on('render-process-gone', () => app.exit(1));
  // Botão direito: copiar e colar, como em qualquer caixa de texto (sem recarregar nem inspecionar)
  const EDITAR = {pt: ['Recortar', 'Copiar', 'Colar', 'Selecionar tudo'], en: ['Cut', 'Copy', 'Paste', 'Select all'],
    es: ['Cortar', 'Copiar', 'Pegar', 'Seleccionar todo']};
  web.on('context-menu', async (_e, p) => {
    if(!p.isEditable && !p.selectionText) return;
    const idioma = await web.executeJavaScript("localStorage.getItem('fio.idioma')").catch(() => 'pt');
    const [recortar, copiar, colar, tudo] = EDITAR[idioma] || EDITAR.pt;
    const itens = p.isEditable ? [
      {role: 'cut', label: recortar, enabled: p.editFlags.canCut},
      {role: 'copy', label: copiar, enabled: p.editFlags.canCopy},
      {role: 'paste', label: colar, enabled: p.editFlags.canPaste},
      {type: 'separator'},
      {role: 'selectAll', label: tudo},
    ] : [{role: 'copy', label: copiar}];
    Menu.buildFromTemplate(itens).popup({window: win});
  });
  ipcMain.on('fio', (event, texto) => {
    if(event.senderFrame !== web.mainFrame || web.getURL() !== pagina || typeof texto !== 'string') return;
    if(!texto.includes('\n')) process.stdout.write('fio:' + texto + '\n');
  });
  linhas.on('line', linha => {
    if(win.isDestroyed()) return;
    const {js, apresentar, manter: segundoPlano, sair, pasta} = JSON.parse(linha);
    if(sair){ app.quit(); return; }
    if(typeof segundoPlano === 'boolean') manter = segundoPlano;
    if(apresentar){ if(win.isMinimized()) win.restore(); win.show(); win.focus(); }
    // o seletor de pastas do sistema: a escolha (ou null, se cancelou) volta para o Python
    // (com a janela escondida, quem pediu foi a tela do Fio dentro do Slack: o seletor abre solto)
    if(pasta) dialog.showOpenDialog(...(win.isVisible() ? [win] : []), {title: pasta.titulo, defaultPath: pasta.inicial, properties: ['openDirectory']})
      .then(r => r.canceled ? null : r.filePaths[0] || null, () => null)
      .then(p => process.stdout.write('janela:pasta:' + JSON.stringify(p) + '\n'));
    if(js && web.getURL() === pagina) web.executeJavaScript(js).catch(() => {});
  });
  if(process.env.FIO_OCULTA !== '1') win.once('ready-to-show', () => win.show());
  await win.loadURL(pagina);
}).catch(() => app.exit(1));
