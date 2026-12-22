# Display font

`wdxl-lubrifont-tc-subset.woff2` is [WDXL Lubrifont TC](https://github.com/NightFurySL2001/WD-XL-font)
under the SIL Open Font License (`OFL.txt`), cut down from 10.3 MB to the characters in `glyphs.txt`.
Only the headline and the wordmark use it.

When a headline gains a new character, `npm test` names it. Add it to `glyphs.txt` and rebuild from
the [full font](https://github.com/google/fonts/tree/main/ofl/wdxllubrifonttc):

```bash
uvx --from "fonttools[woff]" pyftsubset WDXLLubrifontTC-Regular.ttf \
  --text-file=glyphs.txt --unicodes=U+200B --flavor=woff2 --layout-features='*' \
  --output-file=wdxl-lubrifont-tc-subset.woff2
```
