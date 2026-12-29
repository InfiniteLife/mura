# Release plan

Windows x64 and Macs with Apple silicon. Nothing has been published yet. Keep the
acceptance checklist for [Windows](windows-preview.md#clean-machine-acceptance) or
the [Mac](mac-preview.md#clean-mac-acceptance) with its build.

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

## Mac installer

`npm run package:mac` builds a disk image, on your own Mac or on one of GitHub's.
The [Mac preview](mac-preview.md) describes both. Before a release:

1. **Clean-Mac test.** Go through the [checklist](mac-preview.md#clean-mac-acceptance)
   on a Mac that has never had Mura or its tools.
2. **First start.** Without a paid Apple developer account, macOS blocks the app
   until the person allows it under **System Settings > Privacy & Security**. The
   download page has to show the [steps](mac-preview.md#install).
3. **ComfyUI.** Mura can only install it on Windows. The app says so, and the
   download page should too.
