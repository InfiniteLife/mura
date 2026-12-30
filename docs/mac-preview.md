# Mac preview

For Macs with Apple silicon (M1 or newer) and macOS 13 or newer. Intel Macs are
not supported.

## Install

1. Download
   [`Mura-0.1.0-preview-mac-arm64.dmg`](https://github.com/InfiniteLife/mura/releases/download/v0.1.0-preview/Mura-0.1.0-preview-mac-arm64.dmg),
   open it and drag **Mura Preview** into **Applications**.
2. Open it from Applications. macOS blocks the first start because Mura isn't
   registered with Apple. Choose **Done**, not the highlighted **Move to Trash**.
3. Open **System Settings > Privacy & Security**, scroll down to **Security**
   and choose **Open Anyway**. Choose it again in the window that appears, then
   enter your password. macOS remembers the choice.
   [Apple's guide](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unidentified-developer-mh40616/mac)
   shows the same steps.

Boards work without Node.js, Git, a login or model files. Mura keeps its settings
in `~/Library/Application Support/Mura Preview`. Your projects stay in the
folders you choose. To update, quit Mura and drag the new version over the old
one. To uninstall, move the app to the Trash.

## What is different on a Mac

- Press `Cmd` instead of `Ctrl` and `Option` instead of `Alt`. `Ctrl`+click opens
  the right-click menu, as it does everywhere on a Mac. On most laptops, `F2`
  also needs `fn`.
- On a trackpad, pinch to zoom and scroll with two fingers to move the board. A
  mouse wheel zooms, as on Windows. A Magic Mouse scrolls like a trackpad, so
  hold `Cmd` to zoom with it.
- Mura looks for Blender in Applications and in Steam. It looks for Codex in
  Applications and in the places where Homebrew and npm install it.
- Image generation hasn't been tested on a Mac, neither with ComfyUI nor with Codex
  or Tripo. Mura also can't install ComfyUI for you there. Connect to a running
  server or choose an existing ComfyUI folder.

## Build

You need a Mac with Apple silicon, Xcode 26 or newer, Node 24, Python 3.11 or
newer and Git.

```sh
npm ci
npm run setup:electron
npm run package:mac
```

The disk image and its SHA-256 file end up in `release/`. The first build
downloads a hash-pinned copy of [dmgbuild](https://github.com/dmgbuild/dmgbuild).
No signing service or publisher is contacted.

Without a Mac, open **Actions > Mac installer** on GitHub and choose **Run
workflow**. It builds the disk image on one of GitHub's Macs, checks the installed
app and keeps the result for a week.

The app has a free signature that names no publisher. Apple silicon refuses to
start apps without one, and macOS asks on the first start because of the missing
name. The notices are in the app under `Contents/Resources`.

## Developer checks

With the preview in Applications, run these from the checkout. They use hidden
windows and temporary profiles, and each one makes sure it started the installed
app. They don't replace the next section.

```sh
npm run check:mac -- --installed-preview
npm run check:project -- --installed-preview
npm run check:pdf -- --installed-preview --preserve-clipboard
npm run check:tools -- --installed-preview
```

## Clean-Mac acceptance

Use a Mac with Apple silicon that has never had Mura, development tools or
provider software. Download the disk image and its checksum with a browser, so
macOS treats them the way it will for everyone else. Add a test PNG and a
searchable PDF, then disconnect the network. Record the macOS version, the results
and any warnings.

1. Compare `shasum -a 256 Mura-0.1.0-preview-mac-arm64.dmg` with the reviewed
   checksum. Stop on a mismatch.
2. Install and start Mura as described above. Write down what macOS says. Keep
   Mura in the Dock, quit it and start it from there. Check the icon, the single
   window and the first-run board.
3. Follow steps 3 to 5 of the [Windows checklist](windows-preview.md#clean-machine-acceptance),
   using Preview instead of Paint (**File > New from Clipboard**).
4. Quit Mura and move it to the Trash. Check that the moved project and its media
   are still there. Install Mura again and reopen that project. Report any failure
   with its exact step.

Don't publish the disk image until this checklist and the release review pass.
