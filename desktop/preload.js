// Bridge between the GrandJob web app and Windows (file dialogs, email, backups).
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (args = {}) => ipcRenderer.invoke(`gj:${name}`, args);

contextBridge.exposeInMainWorld('GrandJobDesktop', {
  platform: 'windows',
  sendMail: call('sendMail'),
  oauthSignIn: call('oauthSignIn'),
  oauthRefresh: call('oauthRefresh'),
  saveAs: call('saveAs'),
  chooseFolder: call('chooseFolder'),
  writeToFolder: call('writeToFolder'),
  canWriteFolder: call('canWriteFolder'),
  listFolder: call('listFolder'),
  readFolderFile: call('readFolderFile'),
  saveLocalBackup: call('saveLocalBackup'),
  listLocalBackups: call('listLocalBackups'),
  readLocalBackup: call('readLocalBackup'),
  deleteLocalBackup: call('deleteLocalBackup'),
  composeEmail: call('composeEmail'),
  openExternal: call('openExternal'),
});
