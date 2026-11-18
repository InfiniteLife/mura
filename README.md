# Mura

Mura is a desktop workspace for collecting references and tracking game-development progress.
Build it incrementally, starting with a comfortable image-and-notes board.

Repository: [InfiniteLife/mura](https://github.com/InfiniteLife/mura).

Free to use for hobby projects and commercial game development. See [Licensing](#licensing)
for what you can do with Mura itself.

## Status

Planning repository. Electron is selected; application implementation has not started.
The initial implementation proposal uses React, TypeScript, and the tldraw SDK.
No runnable app, production-readiness claim, or performance measurement is implied.

## Start Here

- [Feature inventory](docs/feature-inventory.md): the user's ideas, priorities, and deferred features.
- [Roadmap](docs/roadmap.md): small deliverables rather than a fixed all-features specification.
- [First-board design](docs/superpowers/specs/2026-11-14-first-desktop-board-design.md): proposed first development slice.
- [Implementation plan](docs/superpowers/plans/2026-11-14-first-desktop-board.md): concrete tasks for that slice.

The existing browser-based image-pipeline experiment is a separate reference project.
Its files and saved browser data are not moved, imported, or replaced by this repository.

## Licensing

Mura's original code and documentation are **source-available** under the
[Apache License 2.0 with the Commons Clause 1.0](LICENSE). The two parts apply
together; this is not plain Apache 2.0 or an open-source license.

- **Use Mura to make a game you sell.** Hobbyists, freelancers, and studios can
  use the app internally for free. You do not need permission from Mura to sell
  your own games, artwork, or other work just because you used the app.
- **Modify Mura and share it for free.** When distributing a fork, keep the
  license and attribution notices and identify files you changed.
- **Get separate permission to sell Mura itself.** You cannot rebrand Mura and
  sell it, or charge others for a hosted Mura service, under this license.
  The restriction also covers paid offerings, including hosting or support,
  whose value comes entirely or substantially from Mura's functionality.

Third-party software and assets keep their own licenses. In particular,
[Excalidraw's MIT license](https://github.com/excalidraw/excalidraw/blob/a2ec2889babf7d2295469c6d90ebe77fae57df84/LICENSE)
and the [tldraw SDK's separate terms](https://tldraw.dev/community/license)
are not replaced by Mura's license. Mura does not grant rights to someone
else's artwork, models, or other content you bring into a board.
