"""Crop the transparent margin off title logos (campaign `logo` images), in place.

    python scripts/trim_logos.py            # every campaign logo
    python scripts/trim_logos.py uploads/x.png ...   # specific files

Pixels with alpha <= 8 count as empty. Images with no transparent border are left alone.
(New logos are trimmed in the browser when uploaded; this is for ones uploaded before that.)
"""
import glob, json, sys
from PIL import Image

def trim(path):
    im = Image.open(path)
    rgba = im.convert("RGBA")
    box = rgba.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    if not box or box == (0, 0, *rgba.size):
        print("unchanged", path); return
    out = rgba.crop(box)
    out.save(path, optimize=True)
    print("trimmed %s %s -> %s" % (path, rgba.size, out.size))

paths = sys.argv[1:]
if not paths:
    for f in glob.glob("content/campaigns/*.json"):
        logo = json.load(open(f, encoding="utf8")).get("logo")
        if logo and logo.startswith("/uploads/"): paths.append(logo[1:])
for p in paths: trim(p)
