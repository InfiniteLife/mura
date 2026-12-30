# Release plan

Windows x64 and Macs with Apple silicon. The first preview,
[0.1.0](https://github.com/InfiniteLife/mura/releases/tag/v0.1.0-preview),
was published on December 30, 2026. Keep the acceptance checklist for
[Windows](windows-preview.md#clean-machine-acceptance) or the
[Mac](mac-preview.md#clean-mac-acceptance) with its build.

## Showcase

The [README](../README.md) shows each interface idea as a short silent loop.
The stories below are for longer clips with captions.

**One character, four short decisions.** Follow Neroli, a dragon alchemist
with a red dress, a saffron bow and a vial of bottled sunlight. Begin on
the finished artwork so viewers know what they are looking for. Keep the
same project, palette and camera landmarks from clip to clip. Each clip
should make sense without sound or the other three.

1. **Meet Neroli (30 s).** What makes her recognizable? Open on the face,
   pull back to the character board, bring in the portrait and arrange two
   close-ups. Zoom into the orange pendant and the matching flask. Leave
   the note "Repeat the citrus shape." Save and reopen on the finished
   board. Show that the notes and details are still editable.
2. **Red or teal? (15 s).** Compare two costume studies of the same character
   in an image stack. Hold Alt and scroll to peek, expand to compare,
   make red the cover, then collapse. End on the red dress and a count
   of two. No recoloring tool is implied: both images are imported.
3. **Check the brief (20 s).** Can we crop a portrait without losing the
   horns? Open the PDF card, search for "silhouette", and return to the
   board. Mark the tops of both horns on Annotations. Toggle the ink off
   and back on, leaving the source untouched. These are review marks,
   not an automatic crop.
4. **Optional: AI tools (30 s).** Can we explore Neroli's potion as a
   separate prop? Start in Settings > Tools. Show a local ComfyUI image
   workflow, a Codex image edit with the character reference, and a Tripo
   image-to-mesh step. Show the connection and input choices, not an
   automatic chain. Label ComfyUI's local model requirement, Codex sign-in
   and external processing, and the chosen Tripo account and potential
   credit cost. End on the board. For a setup-only cut, stop before
   submission and label it as such. Never substitute a simulated result.

Lead with clip 1. Use clip 2 as a standalone short. Clips 1-3 need no
account, AI tools or agents. Put clip 4 in its own optional section.
Keep the saved-project **Read and append** default for connected agents
distinct from generation, which is off on new profiles.

### Before recording

- Review the actual artwork, brief and shot list. Use only original or
  cleared assets and verify permissions for public use. Keep source prompts,
  private reference images, user boards and media out of the repository.
- Use the installed candidate, a fresh profile and a dedicated demo project.
  Keep generation off for clips 1-3. Use a separate profile for clip 4.
  Don't upload images, submit provider jobs or spend credits without approval.
- Keep real controls visible and personal paths, connection secrets,
  notifications and other windows out of frame. Review readable captions
  at phone size and motion while zooming, switching versions and drawing.

## Launch order

1. **Quality and privacy.** Test fresh and returning profiles, save,
   recovery, import, stacks, markup and search. Review dependencies,
   history, branches, author emails, issues, PRs, attachments and assets.
2. **Installers.** Package the Excalidraw application, offline reader, fonts,
   notices and optional helpers for Windows x64 and Apple silicon. Keep
   development shortcuts and profiles separate.
3. **Clean-machine acceptance.** Install offline as a normal user without
   Node.js, Git, a checkout or providers, on Windows and on a Mac. Test moving
   the project, restart, recovery, clipboard, pinning and uninstall. A
   restricted PATH on a development machine does not pass this gate. Either
   build can be released first.
4. **Record approved clips.** Record the reviewed stories on the tested
   build. Keep draft footage private.
5. **Review together before publication.** Review the installers, checksums,
   signing status, limits, notices, footage and repository exposure.
   Only after explicit approval, make the repository public and publish the
   reviewed release. Describe Mura as source-available under its
   [existing license](../LICENSE). Verify the public links signed out.
6. **Linux.** Test it independently, and port or clearly mark the Windows-only
   parts before advertising native support.

## Installers

`npm run package:win` and `npm run package:mac` build them, the Mac one also on one
of GitHub's Macs. The [Windows](windows-preview.md) and [Mac](mac-preview.md) guides
describe how. Neither installer is signed, so the README's
[Install section](../README.md#install) prepares people for the warnings. The
download page should link to it. Before a release:

1. **Clean computers.** Go through the checklist for
   [Windows](windows-preview.md#clean-machine-acceptance) and
   [Mac](mac-preview.md#clean-mac-acceptance).
2. **Windows Defender.** Download the finished installer with a browser on a clean
   PC before anyone else does. On December 30, 2026, Defender took a brand-new build
   for a virus (`Trojan:Win32/Wacatac.C!ml`) and accepted the same file within the
   hour. If that happens, try again later and
   [report the mistake to Microsoft](https://www.microsoft.com/en-us/wdsi/filesubmission)
   as a software developer. That is free, but needs a Microsoft account. Every new
   build starts from zero.
3. **Image generation on a Mac.** Test it with ComfyUI, Codex and Tripo, or keep the
   note in the README that says it is untested.
4. **Links.** Point the downloads in the README and both guides to the new release.
