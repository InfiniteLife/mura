# Private Windows x64 preview

## Build

From a Windows x64 checkout with Node 24, npm and Git, install the locked
dependencies with `npm ci` and set up Electron per the README. Run
`npm run package:win`. The task checks the pinned Excalidraw build, typechecks
and builds the default application. It downloads hash-pinned NSIS and rcedit
archives on first use. No signing service or publisher is contacted.
`release/` holds the unsigned installer and matching SHA-256 file. Do not
publish the build cache or the working directory.

The per-user installer adds **Mura Preview** to Start. It does not require
Node.js, Git, a login or model files to work with boards. It installs to
`%LOCALAPPDATA%\Programs\Mura Preview`, with a separate
`%APPDATA%\Mura Preview` profile. Uninstall the previous preview before
installing another. Keep projects outside the installation directory.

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

Keep the installer private until this checklist and the release review pass.
