# The Wallet card's images

The key card (a generic pass) carries nine PNGs. Wallet picks the one for
the phone's screen (@1x, @2x or @3x). The function carries them as base64
in `../images.ts`, which `scripts/wallet-pass-images.mjs` writes from this
folder: an edge function is deployed as code.

| File | Size (pixels) | What it is | Made from |
|---|---|---|---|
| `icon.png`, `icon@2x.png`, `icon@3x.png` | 29×29, 58×58, 87×87 | The card's icon on the Lock Screen and in notifications | The app icon, `assets/icon.png`, downscaled |
| `logo.png`, `logo@2x.png`, `logo@3x.png` | 29×30, 59×60, 88×90 (30 high, width in proportion) | Top left of the card | The V and its rule from `assets/icon.png`, as a mask, in champagne `#E6D3A6` on transparent |
| `thumbnail.png`, `thumbnail@2x.png`, `thumbnail@3x.png` | 90×60, 180×120, 270×180 | Top right of the front, beside the Nº: the whole key, lying flat | The owner's 3D gold key (the model the app's key screen draws), rendered front on and horizontal: the bow with its V on the left, the shaft, the bit on the right; on transparent |

No photograph is used, of a member or from the demo. There is no `strip`
image: a generic card does not show one.

### Why the thumbnail is 3:2

Wallet gives a generic card's thumbnail a space of 90×90 points and shows
any image whose sides are between 2:3 and 3:2 without cropping it, scaled
to fit. Build 77's thumbnail was square and held only the key's round bow,
so on the card it read as a coin. A key lying flat is long and low, so the
thumbnail is 3:2 (90×60 points), the widest Wallet shows whole: the key
spans nearly its full width, and is transparent all round its edges, so
nothing is cut off. `tests/wallet-pass.test.ts` checks the sizes, the
transparent edges and that the bow is on the left and the bit on the right.

## Making them again

From the repository's root, with ImageMagick 6 (`convert`). No dates or
text chunks go into the PNGs, so the icon's and the logo's commands write
the same bytes each time; the thumbnail's start from a render of the key
(`KEY.png`, below).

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

# thumbnail: the whole key from KEY.png (below), trimmed, then centred on 3:2
# with a little transparent margin all round (87, 175 and 262 pixels wide)
for s in 90x60:87:thumbnail.png 180x120:175:thumbnail@2x.png 270x180:262:thumbnail@3x.png; do
  box=${s%%:*}; r=${s#*:}
  convert KEY.png -trim +repage -filter Lanczos -resize ${r%%:*}x -background none -gravity center -extent $box $PNG PNG32:$OUT/${r#*:}
done
rm -r $T

node scripts/wallet-pass-images.mjs
```

`KEY.png` is a large still of the 3D gold key on transparent (the
committed thumbnails come from one of 2250×738 pixels): the key front on,
lying flat, the bow with its V on the left and the bit on the right, lit as
the key screen lights it. It is a render, not a file in the repository:
take it from the key screen's 3D model with a transparent background. A
new render gives very nearly the same thumbnails, not the same bytes.

## Replacing one

The owner may replace any of these PNGs with one of the same name and the
same size (the logo: the same height, at most 160, 320 or 480 wide), for
example another render of the key for the thumbnail: the whole key, lying
flat with the bow on the left, on transparent with a little clear margin
all round (the tests check that nothing touches the edges). Then, from the
repository's root:

```sh
node scripts/wallet-pass-images.mjs
```

The script checks each PNG's size before it writes `images.ts`, and
`node scripts/wallet-pass-images.mjs --check` says whether `images.ts`
still matches this folder (`tests/wallet-pass.test.ts` checks the same).
Commit the PNGs and `images.ts` together, then deploy `wallet` and
`wallet-pass` again (KEYS.md). Every card added after that has the new
images. A card already in Wallet keeps the ones it was added with: the
club sends Wallet no pushes yet, and the `wallet` function hands Wallet a
newer card only once the key itself has changed (lost, revoked). To see
the new picture, the member removes the card from Wallet (Remove Pass, in
the card's details) and adds it again from their key screen; its Nº and
QR are the same as before.
