# Windows preview

For 64-bit Windows 10 or newer.

## Install

1. Download
   [`Mura-0.1.0-preview-win-x64.exe`](https://github.com/InfiniteLife/mura/releases/download/v0.1.0-preview/Mura-0.1.0-preview-win-x64.exe).
   Edge holds it back because few people have downloaded it. Point at the file and
   choose **... > Keep**. Then open the arrow beside **Delete** and choose **Keep
   anyway**. Other browsers may ask in their own words.
2. Open the file. Windows says that it protected your PC, because Mura isn't signed.
   Choose **More info > Run anyway**.
3. Follow the installer. It doesn't need an administrator password and adds **Mura
   Preview** to Start.

Boards work without Node.js, Git, a login or model files. Mura is installed in
`%LOCALAPPDATA%\Programs\Mura Preview` and keeps its settings in
`%APPDATA%\Mura Preview`. Keep your projects in a folder of your own. To update,
uninstall the old version under **Settings > Apps > Installed apps** first. Your
projects and settings stay.

### If your antivirus reports a virus

New programs without a signature are sometimes mistaken for a virus. On December 30,
2026, Microsoft Defender blocked one build of this installer on a clean PC and accepted
the same file within the hour. So wait an hour and download it again. If Defender still
blocks it and you trust this repository, make an exception:

1. Open **Windows Security > Protection history** and select the entry for the
   installer. Under **Actions**, choose **Allow on device** or **Allow**. If there is
   only **Restore**, choose that first, then **Allow on device** in the new entry.
   [Microsoft's guide](https://support.microsoft.com/en-us/windows/protection-history-f1e5fd95-09b4-46d1-b8c7-1059a1e09708)
   explains the entries.
2. Download the installer again. A blocked copy stays blocked.
3. Compare the checksum before you open it. In PowerShell,
   `Get-FileHash .\Mura-0.1.0-preview-win-x64.exe` has to show the value from the
   `.sha256` file that belongs to the installer. If it doesn't, delete the installer.
4. Once Mura is installed, delete the installer and take the exception back: under
   **Virus & threat protection > Allowed threats**, select the entry and choose **Don't
   allow**. Until then, Defender ignores every file it reports under that name, not only
   Mura.

Leave Defender itself on. Other antivirus programs have their own list of exceptions.

### If Smart App Control blocks Mura

Some Windows 11 PCs have Smart App Control. It blocks new programs without a
signature and [allows no exception](https://support.microsoft.com/en-us/topic/what-is-smart-app-control-285ea03d-fa88-4d56-882e-6698afdb7003)
for a single one, so Mura runs only where it is off. The switch is under **Windows
Security > App & browser control**. It lowers the protection of the whole PC, so
think twice before you change it for one app.

## Build

You need 64-bit Windows, Node 24, npm and Git.

```sh
npm ci
npm run setup:electron
npm run package:win
```

The last command checks the pinned Excalidraw build and the types, builds the app
and packs it. It downloads hash-pinned NSIS and rcedit archives on first use. The
installer and its SHA-256 file end up in `release/`. No signing service or publisher
is contacted. Don't publish the build cache or the working directory.

The Electron and Chromium notices are next to Mura.exe. Under
`resources\app`, see LICENSE, the main, renderer and helper THIRD-PARTY.md
files, renderer Excalidraw and font notices and the PDF reader licenses.
For the optional agent bridge use the installed script shown in Settings
with Node 24. Blender, Codex, ComfyUI models and Tripo accounts are not
bundled. Saved projects default to Read and append for connected local
agents. Change this under Settings > Agents before connecting a client.

## Developer checks

With this preview installed, run the following from the checkout. The
runner uses Playwright, hidden windows, temporary profiles and a restricted
application PATH. Each check asserts it launched the installed application.
These checks substitute file pickers; they do not replace the next section.

```powershell
npm run check:project -- --installed-preview
npm run check:pdf -- --installed-preview --preserve-clipboard
npm run check:tools -- --installed-preview
```

## Clean-machine acceptance

Use a disposable Windows x64 VM or PC with no Mura profile, development
tools or provider software. Use a standard account. Transfer just the
installer, checksum, a test PNG and searchable PDF. Disconnect the network.
Record the build hash, OS build, account type, results and any warnings.

1. Compare `Get-FileHash .\Mura-0.1.0-preview-win-x64.exe -Algorithm SHA256`
   with the reviewed checksum. Record signing status. Stop on a mismatch
   or policy block; don't disable security controls.
2. Install normally. No administrator prompt, downloads or terminal should
   be needed. Launch from Start, pin to the taskbar, close and relaunch
   from the pin. Check the icon, single window and first-run board.
3. Drop the PNG twice. Compare versions in a stack, unstack, add a note
   and toggle annotation ink. Copy a single image into Paint and check
   original dimensions. Drop the PDF, open it and search for known text.
4. Use the native folder picker to save under Documents. Make another
   edit and wait for Saved. Restart. Move the closed project to a different
   folder and remove the external **test copies** of the PNG and PDF.
   Open the moved project via the picker. Verify both originals and edits.
5. Make two saved edits on a disposable duplicate. Close Mura. On that
   duplicate only, move the active board JSON aside and put malformed JSON
   in its place. Confirm the app reports a problem, does not overwrite it
   on cancel and can explicitly restore a previous valid version.
6. Close Mura and uninstall from Installed apps. Verify the shortcut and
   binaries are gone and the moved project and media remain. Reinstall
   and reopen that project. Report any failure with its exact step.

Don't publish the installer until this checklist and the release review pass.
