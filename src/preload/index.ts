import { contextBridge, ipcRenderer, IpcRendererEvent, webUtils } from 'electron'
import { IPC } from '../shared/types'
import type { AppSettings, BookData, FolioApi, LibraryState, ReadingStats, SyncProgress, UpdateStatus } from '../shared/types'
import type { LibraryHealth } from '../shared/data-safety'
import type { DictionaryState } from '../shared/dictionary'


function subscribe<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, ...args: unknown[]): void => cb(...(args as T))
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: FolioApi = {
  platform: process.platform,
  getLibrary: () => ipcRenderer.invoke(IPC.getLibrary),
  importFiles: (paths, as) => ipcRenderer.invoke(IPC.importFiles, paths ?? null, as),
  onOpenReport: (cb) => subscribe<[]>(IPC.openReport, cb),
  takeOpenReports: () => ipcRenderer.invoke(IPC.takeOpenReports),
  pathForFile: (file) => webUtils.getPathForFile(file),
  updateBook: (id, patch) => ipcRenderer.invoke(IPC.updateBook, id, patch),
  markFinished: (ids, as) => ipcRenderer.invoke(IPC.markFinished, ids, as),
  removeBooks: (ids) => ipcRenderer.invoke(IPC.removeBooks, ids),
  forgetRead: (id) => ipcRenderer.invoke(IPC.forgetRead, id),
  reorderBooks: (ids) => ipcRenderer.invoke(IPC.reorderBooks, ids),
  saveCover: (id, bytes) => ipcRenderer.invoke(IPC.saveCover, id, bytes),
  clearCover: (id) => ipcRenderer.invoke(IPC.clearCover, id),
  readBookFile: (id) => ipcRenderer.invoke(IPC.readBookFile, id),
  readBookHead: (id, bytes) => ipcRenderer.invoke(IPC.readBookHead, id, bytes),
  comicContents: (id) => ipcRenderer.invoke(IPC.comicContents, id),
  comicPage: (id, page) => ipcRenderer.invoke(IPC.comicPage, id, page),
  createCollection: (name, bookIds) => ipcRenderer.invoke(IPC.createCollection, name, bookIds ?? []),
  renameCollection: (id, name) => ipcRenderer.invoke(IPC.renameCollection, id, name),
  deleteCollection: (id) => ipcRenderer.invoke(IPC.deleteCollection, id),
  moveCollection: (id, before) => ipcRenderer.invoke(IPC.moveCollection, id, before),
  addToCollection: (id, bookIds) => ipcRenderer.invoke(IPC.addToCollection, id, bookIds),
  removeFromCollection: (id, bookIds) => ipcRenderer.invoke(IPC.removeFromCollection, id, bookIds),
  updateSettings: (patch) => ipcRenderer.invoke(IPC.updateSettings, patch),
  getBookData: (id) => ipcRenderer.invoke(IPC.getBookData, id),
  saveBookData: (id, patch) => ipcRenderer.invoke(IPC.saveBookData, id, patch),
  saveAnchors: (id, anchors) => ipcRenderer.invoke(IPC.saveAnchors, id, anchors),
  saveBookDataSync: (id, patch) => {
    ipcRenderer.sendSync(IPC.saveBookDataSync, id, patch)
  },
  openBook: (id) => ipcRenderer.invoke(IPC.openBook, id),
  showLibrary: () => ipcRenderer.invoke(IPC.showLibrary),
  showInFolder: (id) => ipcRenderer.invoke(IPC.showInFolder, id),
  openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, url),
  openFeedback: (kind) => ipcRenderer.invoke(IPC.openFeedback, kind),
  isStoreApp: () => ipcRenderer.invoke(IPC.isStoreApp),
  openStoreReview: () => ipcRenderer.invoke(IPC.openStoreReview),
  openDefaultApps: () => ipcRenderer.invoke(IPC.openDefaultApps),
  canBeDefault: () => ipcRenderer.invoke(IPC.canBeDefault),
  installedFonts: () => ipcRenderer.invoke(IPC.installedFonts),
  getUpdateStatus: () => ipcRenderer.invoke(IPC.updateStatus),
  checkForUpdates: () => ipcRenderer.invoke(IPC.checkForUpdates),
  onUpdateStatus: (cb) => subscribe<[UpdateStatus]>(IPC.updateStatusChanged, cb),
  readLegalText: (doc) => ipcRenderer.invoke(IPC.readLegalText, doc),
  setTitleBarColors: (colors) => ipcRenderer.send(IPC.setTitleBarColors, colors),
  toggleFullScreen: () => ipcRenderer.send(IPC.toggleFullScreen),
  isFullScreen: () => ipcRenderer.invoke(IPC.isFullScreen),
  closeWindow: () => ipcRenderer.send(IPC.closeWindow),
  onLibraryChanged: (cb) => subscribe<[LibraryState]>(IPC.libraryChanged, cb),
  onBookProgress: (cb) => subscribe<[string, number]>(IPC.bookProgress, cb),
  onStatsChanged: (cb) => subscribe<[ReadingStats]>(IPC.statsChanged, cb),
  onSettingsChanged: (cb) => subscribe<[AppSettings]>(IPC.settingsChanged, cb),
  onBookDataChanged: (cb) => subscribe<[string, BookData]>(IPC.bookDataChanged, cb),
  onFullScreenChanged: (cb) => subscribe<[boolean]>(IPC.fullScreenChanged, cb),
  addReadingTime: (seconds, bookId) => ipcRenderer.send(IPC.addReadingTime, seconds, bookId),
  renderCard: (spec, action) => ipcRenderer.invoke(IPC.renderCard, spec, action),
  clearReadingStats: () => ipcRenderer.invoke(IPC.clearReadingStats),
  setKeepAwake: (on) => ipcRenderer.send(IPC.setKeepAwake, on),
  setReadingAloud: (on) => ipcRenderer.send(IPC.setReadingAloud, on),
  bookFileUrl: (id) => `folio://book/${encodeURIComponent(id)}`,
  openSettings: () => ipcRenderer.send(IPC.openSettings),
  onOpenSettings: (cb) => subscribe<[]>(IPC.openSettingsEvent, cb),
  quit: () => ipcRenderer.send(IPC.quit),
  storeFetch: (url) => ipcRenderer.invoke(IPC.storeFetch, url),
  storeGet: (req) => ipcRenderer.invoke(IPC.storeGet, req),
  onStoreProgress: (cb) => subscribe<[string, number]>(IPC.storeProgress, cb),
  lookUp: (req) => ipcRenderer.invoke(IPC.dictionaryLookUp, req),
  getDictionaries: () => ipcRenderer.invoke(IPC.dictionaryStates),
  downloadDictionary: (id) => ipcRenderer.invoke(IPC.dictionaryDownload, id),
  cancelDictionary: (id) => ipcRenderer.invoke(IPC.dictionaryCancel, id),
  removeDictionary: (id) => ipcRenderer.invoke(IPC.dictionaryRemove, id),
  dictionaryLicense: (id) => ipcRenderer.invoke(IPC.dictionaryLicense, id),
  onDictionariesChanged: (cb) => subscribe<[DictionaryState[]]>(IPC.dictionariesChanged, cb),
  getSyncInfo: () => ipcRenderer.invoke(IPC.syncInfo),
  enableSync: () => ipcRenderer.invoke(IPC.syncEnable),
  disableSync: () => ipcRenderer.invoke(IPC.syncDisable),
  onSyncProgress: (cb) => subscribe<[SyncProgress | null]>(IPC.syncProgress, cb),
  cancelSync: () => ipcRenderer.send(IPC.syncCancel),
  // your data is safe and yours
  getLibraryHealth: () => ipcRenderer.invoke(IPC.libraryHealth),
  onLibraryHealth: (cb) => subscribe<[LibraryHealth]>(IPC.libraryHealthChanged, cb),
  retrySave: () => ipcRenderer.invoke(IPC.retrySave),
  getBookDataIssue: (id) => ipcRenderer.invoke(IPC.bookDataIssue, id),
  locateBookFile: (id) => ipcRenderer.invoke(IPC.locateBookFile, id),
  getAllAnnotations: () => ipcRenderer.invoke(IPC.allAnnotations),
  saveTextFile: (name, text, format) => ipcRenderer.invoke(IPC.saveTextFile, name, text, format),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  getLibraryInfo: () => ipcRenderer.invoke(IPC.libraryInfo),
  openLibraryFolder: (which) => ipcRenderer.invoke(IPC.openLibraryFolder, which ?? 'library'),
  backupLibrary: (includeBooks) => ipcRenderer.invoke(IPC.backupLibrary, includeBooks),
  chooseBackup: () => ipcRenderer.invoke(IPC.chooseBackup),
  restoreBackup: (token) => ipcRenderer.invoke(IPC.restoreBackup, token)
}

contextBridge.exposeInMainWorld('folio', api)
