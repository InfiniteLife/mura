# Mura public preview proposal

For review before recording or publishing. Windows x64 first. macOS and Linux
follow only after testing on each platform. No public build is available yet.

## What to show

**One story: choosing a photo to hang at home.** Use real photos of a room
and a coastal trip, three finished edits of one photograph, and a short
frame-size PDF. The same desk, light and colors tie the clips together.
Show the choice on screen, not a tour of toolbar buttons.

| Clip | Opening question | What the viewer sees | Closing shot |
| --- | --- | --- | --- |
| A. From camera roll to shortlist, 30 s | Which picture belongs above the sofa? | Start on the room photo. Drop six real photos next to it. Resize and group the candidates, zoom into the detail of a favorite, then zoom out to compare it with the room. | Two finalists next to the room and a note: "Keep the warm light." Reopen the saved board on the same view. |
| B. Pick the edit, 15 s | Same photo. Which finish? | Stack three real edits. Hold Alt and scroll to compare at the same position. Expand the stack to see them together. | Make the warmer edit the cover. Collapse to one image with all three versions intact. |
| C. Check the fit, 20 s | Will the frame crop the horizon? | Open a PDF card, search for the frame size, then return to the photo. Mark the risky edge on an annotation layer and add a note with the opening size. | Toggle the ink off and back on. The original stays clean. The marks are a visual guide, not an automatic measurement. |

Lead the README with A. B is the strongest standalone short. Use C to show
why a board is useful beyond collecting pictures. Hold 3D inspection for a
separate artist demo. Keep AI out of A-C. A later **Optional: AI workflows**
clip could start in Settings > Tools, name the provider and clearly label
prerequisites and costs. It is not part of the core launch or a prerequisite.

### Before recording

- Approve the clips and a contact sheet of the actual photos and document.
  Use original or cleared work, keep a source and credit list, and confirm
  that edits and public video use are permitted. No user boards, private
  media, test patterns, simulated results or placeholder screenshots.
- Record the actual Windows candidate with a fresh profile and a dedicated
  demo project, generation tools off and no agent attached. Keep the real
  controls visible. Exclude personal paths, other windows and notifications.
- Review short silent cuts with readable captions at phone size. Check motion
  while zooming, switching images and turning annotations on and off. Verify
  that captions describe what the app does, not what the edit implies.

## Launch order

1. **Private quality review.** Check a fresh profile and a returning user.
   Exercise import, stack comparison, markup, search, autosave and recovery.
   Confirm agent permissions are explained independently of generation.
   Run a clean source build, review dependency findings, and inspect the full
   repository history, branches, issues, PRs and attachments for private
   material, credentials and media before changing visibility. Check that
   the author email in commit history is suitable for public display.
2. **Private Windows x64 candidate.** Package the default Excalidraw app,
   not the checkout launcher or legacy app. Bundle the offline reader, fonts,
   notices and runtime dependencies. Test relaunch and taskbar shortcuts,
   helper paths for Blender and optional agent setup, and separation from
   development profiles. No Node.js, Git, provider or login for core boards.
3. **Clean-machine acceptance.** Install as a normal user. Check offline
   first launch, native file dialogs, image copy into another application,
   save, move the project, restart, recover and uninstall without removing
   projects. Review signing status, checksum, known limits and third-party
   notices against the actual download. A source build does not pass this gate.
4. **Review and publish.** Record the agreed clips from the candidate.
   Review the Windows download, release notes, footage, credits and repository
   exposure together. Only after explicit publication approval, make the repo
   public and publish the reviewed release. Describe Mura as source-available
   under its [existing license](../LICENSE). Verify the public links signed out.
5. **Other platforms.** Test macOS and Linux independently. Verify packaging,
   shortcuts, file dialogs, clipboard and recovery. Port or explicitly mark
   Windows-only agent access, Blender discovery and guided ComfyUI setup
   before advertising support.
