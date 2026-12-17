# The Wallet card's images

The key card (a generic pass) carries nine PNGs. Wallet picks the one for
the phone's screen (@1x, @2x or @3x). The function carries them as base64
in `../images.ts`, which `scripts/wallet-pass-images.mjs` writes from this
folder: an edge function is deployed as code.

| File | Size (pixels) | What it is | Made from |
|---|---|---|---|
| `icon.png`, `icon@2x.png`, `icon@3x.png` | 29×29, 58×58, 87×87 | The card's icon on the Lock Screen and in notifications | The app icon, `assets/icon.png`, downscaled |
| `logo.png`, `logo@2x.png`, `logo@3x.png` | 29×30, 59×60, 88×90 (30 high, width in proportion) | Top left of the card | The V and its rule from `assets/icon.png`, as a mask, in champagne `#E6D3A6` on transparent |
| `thumbnail.png`, `thumbnail@2x.png`, `thumbnail@3x.png` | 90×90, 180×180, 270×270 | Right of the Nº, on the front | The round V medallion of the gold key, cut from its render (`assets/brand/key.png`, 1320×400, transparent) with an ellipse, on transparent |

No photograph is used, of a member or from the demo. There is no `strip`
image: a generic card does not show one.

## Making them again

From the repository's root, with ImageMagick 6 (`convert`). The commands
write the same bytes each time: no dates or text chunks go into the PNGs.

```sh
T=$(mktemp -d)
OUT=supabase/functions/wallet-pass/assets
PNG="-strip -define png:exclude-chunks=bKGD,cHRM,gAMA,sRGB,tEXt,tIME,zTXt,iTXt,date,time"

# icon: the app icon, downscaled
for s in 29:icon.png 58:icon@2x.png 87:icon@3x.png; do
  convert assets/icon.png -filter Lanczos -resize ${s%%:*}x${s%%:*} $PNG PNG24:$OUT/${s#*:}
done

# logo: the V and its rule from the app icon as a mask, champagne #E6D3A6 on transparent
convert assets/icon.png -crop 544x557+242+258 +repage -colorspace gray -negate -level 3.5%,76% $T/logo-mask.png
convert -size 544x557 xc:"#E6D3A6" $T/logo-mask.png -alpha off -compose CopyOpacity -composite $T/logo.png
for s in 30:29:logo.png 60:59:logo@2x.png 90:88:logo@3x.png; do
  h=${s%%:*}; r=${s#*:}; w=${r%%:*}
  convert $T/logo.png -filter Lanczos -resize x$h -background none -gravity center -extent ${w}x$h $PNG PNG32:$OUT/${r#*:}
done

# thumbnail: the bow's medallion, cut from the gold key render with an ellipse
convert -size 1320x400 xc:black -fill white -draw "ellipse 336.25,222.5 161.5,172.5 0,360" -blur 0x0.6 $T/ellipse.png
convert assets/brand/key.png \( +clone -alpha extract $T/ellipse.png -compose multiply -composite \) -alpha off -compose CopyOpacity -composite -crop 352x352+162+47 +repage $T/medallion.png
for s in 90:thumbnail.png 180:thumbnail@2x.png 270:thumbnail@3x.png; do
  convert $T/medallion.png -filter Lanczos -resize ${s%%:*}x${s%%:*} $PNG PNG32:$OUT/${s#*:}
done
rm -r $T

node scripts/wallet-pass-images.mjs
```

`assets/brand/key.png` is the gold key render the app's key screen shows
(the transparent 1320×400 still of the key's front).

## Replacing one

The owner may replace any of these PNGs with one of the same name and the
same size (the logo: the same height, at most 160, 320 or 480 wide), for
example a photograph of the real key for the thumbnail, on transparent or
on the card's own dark `rgb(28, 25, 21)`. Then, from the repository's root:

```sh
node scripts/wallet-pass-images.mjs
```

The script checks each PNG's size before it writes `images.ts`, and
`node scripts/wallet-pass-images.mjs --check` says whether `images.ts`
still matches this folder (`tests/wallet-pass.test.ts` checks the same).
Commit the PNGs and `images.ts` together, then deploy `wallet` and
`wallet-pass` again (KEYS.md). Cards already in Wallet keep their old
images until they are updated, which comes with build 77.
