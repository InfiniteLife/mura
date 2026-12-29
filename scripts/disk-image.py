# Settings for dmgbuild: how the disk image looks when it opens. Run by package-macos.mjs.
import os

app = defines["app"]
name = os.path.basename(app)
files = [app]
symlinks = {"Applications": "/Applications"}
icon = os.path.join(app, "Contents/Resources/Mura.icns")
format = "ULMO"
background = "resources/brand/disk-image.png"
window_rect = ((240, 180), (660, 420))
icon_size = 120
text_size = 13
icon_locations = {name: (170, 190), "Applications": (490, 190)}
