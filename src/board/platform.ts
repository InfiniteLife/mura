// The same test Excalidraw uses, so its shortcut labels and Mura's always match.
export const isMac = /Mac/.test(navigator.platform)

/** Shortcut text with the key names printed on this computer's keyboard. */
export const keyNames = (text: string, mac = isMac) =>
  mac ? text.replace(/\bCtrl\b/g, 'Cmd').replace(/\bAlt\b/g, 'Option') : text
