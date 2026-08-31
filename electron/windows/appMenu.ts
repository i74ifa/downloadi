/**
 * The application menu exists mainly to own the tab keyboard shortcuts.
 *
 * This has to be a real menu with accelerators, not a React key handler: when a
 * tab's `WebContentsView` has focus the app renderer never sees a keydown, so
 * Cmd+T would only work while the address bar happened to be focused.
 *
 * Because setting a menu replaces Electron's default one, the standard Edit and
 * Window items are rebuilt here too — without them Cmd+C/Cmd+V stop working
 * inside the embedded pages.
 */
import { Menu, app, shell, type MenuItemConstructorOptions } from 'electron'
import * as tabs from '../browser/tabs'
import { getMainWindow } from './mainWindow'

const isMac = process.platform === 'darwin'

/** Cmd+1..8 jump to a tab; Cmd+9 jumps to the last one, as in Safari/Chrome. */
function tabNumberItems(): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = []
  for (let n = 1; n <= 8; n++) {
    items.push({
      label: `Tab ${n}`,
      accelerator: `CmdOrCtrl+${n}`,
      visible: false,
      click: () => tabs.activateIndex(n - 1),
    })
  }
  items.push({
    label: 'Last Tab',
    accelerator: 'CmdOrCtrl+9',
    visible: false,
    click: () => tabs.activateLast(),
  })
  return items
}

export function buildAppMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? ([
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ] as MenuItemConstructorOptions[])
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Tab',
          accelerator: 'CmdOrCtrl+T',
          click: () => tabs.createTab(),
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => tabs.closeTab(tabs.getActiveTabId()),
        },
        { type: 'separator' },
        {
          label: 'Open in Default Browser',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => tabs.openActiveExternally(),
        },
        ...(isMac ? [] : ([{ type: 'separator' }, { role: 'quit' }] as MenuItemConstructorOptions[])),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Reload Page',
          accelerator: 'CmdOrCtrl+R',
          click: () => tabs.reload(tabs.getActiveTabId()),
        },
        {
          label: 'Back',
          accelerator: 'CmdOrCtrl+[',
          click: () => tabs.goBack(tabs.getActiveTabId()),
        },
        {
          label: 'Forward',
          accelerator: 'CmdOrCtrl+]',
          click: () => tabs.goForward(tabs.getActiveTabId()),
        },
        { type: 'separator' },
        {
          label: 'Show Next Tab',
          accelerator: 'CmdOrCtrl+Shift+]',
          click: () => tabs.cycleTab(1),
        },
        {
          label: 'Show Previous Tab',
          accelerator: 'CmdOrCtrl+Shift+[',
          click: () => tabs.cycleTab(-1),
        },
        ...tabNumberItems(),
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged
          ? []
          : ([
              {
                label: 'Toggle App Developer Tools',
                accelerator: 'CmdOrCtrl+Alt+I',
                click: () => getMainWindow()?.webContents.toggleDevTools(),
              },
            ] as MenuItemConstructorOptions[])),
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? ([{ type: 'separator' }, { role: 'front' }] as MenuItemConstructorOptions[]) : []),
      ],
    },
    {
      role: 'help',
      submenu: [
        {
          label: 'yt-dlp Supported Sites',
          click: () =>
            void shell.openExternal('https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md'),
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
