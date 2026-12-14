// O Python é o único dono dos dados e da ponte. A página tem um só canal de saída.
const {app, BrowserWindow, ipcMain, Menu} = require('electron');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const readline = require('node:readline');
const pagina = pathToFileURL(path.resolve(__dirname, '../ui/index.html')).href;
const [perfil, titulo, fundo] = process.argv.slice(-3);
app.setPath('userData', perfil);
app.setName('Fio');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('class', process.env.FIO_APP_ID || 'io.writechoice.fio');
const linhas = readline.createInterface({input: process.stdin});
let manter = false, saindo = false;
app.on('before-quit', () => { saindo = true; });
linhas.on('close', () => app.quit());
app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const [width,height] = (process.env.FIO_SIZE || '1280x820').split('x').map(Number);
  const win = new BrowserWindow({
    title: titulo, width, height, minWidth: 720, minHeight: 480, frame: false, show: false,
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
  ipcMain.on('fio', (event, texto) => {
    if(event.senderFrame !== web.mainFrame || web.getURL() !== pagina || typeof texto !== 'string') return;
    if(!texto.includes('\n')) process.stdout.write('fio:' + texto + '\n');
  });
  linhas.on('line', linha => {
    if(win.isDestroyed()) return;
    const {js, apresentar, manter: segundoPlano, sair} = JSON.parse(linha);
    if(sair){ app.quit(); return; }
    if(typeof segundoPlano === 'boolean') manter = segundoPlano;
    if(apresentar){ if(win.isMinimized()) win.restore(); win.show(); win.focus(); }
    if(js && web.getURL() === pagina) web.executeJavaScript(js).catch(() => {});
  });
  win.once('ready-to-show', () => win.show());
  await win.loadURL(pagina);
}).catch(() => app.exit(1));
