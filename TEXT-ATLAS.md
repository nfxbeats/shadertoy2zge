# Structured text atlas (version 1)

Use this mode for ticker blocks, scoreboards and other displays where the shader needs to place each entry's lines independently. Ordinary text rendering stays unchanged unless `layout=atlas` is selected.

## Test the sample

1. Use the locally updated converter (`index.html` or `classic.html`). The hosted converter needs these changes published before it recognizes this feature.
2. Paste `samples/structured-ticker.txt`, choose Basic GLSL 120, and convert. A preconverted `samples/structured-ticker.zgeproj` is also supplied.
3. Copy the project into your FL Studio user data folder's `ZGameEditor Visualizer/Effects` directory and load **Structured Text Ticker**.
4. In **Add content > Text**, add this as ONE text line:

   ```text
   BITCOIN=$98,450=+2.5% ~ ETHEREUM=$3,820=-1.2% ~ SOLANA=$215.60=+4.8%
   ```

5. Select that line with **Text line**. The sample displays scrolling blocks with a name, value and change. Font, Font size and Text HSL remain adjustable. Size and Position move/scale the ticker.
6. Try the other lines in `samples/structured-ticker-data.txt` to check `/`, two-line entries, blank fields, and four-line entries. Paste each as a separate FL Studio text entry, not as one multiline record.
7. Try `A=B=C=D=E`: the ticker band should turn red. Correct the data and it should recover. A blank selected line should leave the background and empty band.

The prices are fictional test data. Local conversion, parser and GPU checks do not establish installed FL Studio/NanoVG behavior; visually check the font, line orientation, clipping and scrolling in the host.

## Directive and input rules

```glsl
// iChannel3: Text
// ZGETextOverlay: output=iChannel3 value=none format="{line}" layout=atlas entries="~" fields="=" size=0.22
```

`~` separates entries and `=` separates lines within each entry. `/` stays literal. Both delimiters may be changed to different single printable ASCII characters. There is no delimiter escaping in version 1. Fields preserve their text, including currency symbols, commas and internal whitespace; only surrounding ASCII spaces, tabs and newlines are removed. Unicode is passed to NanoVG; glyph availability depends on the selected font.

Empty fields are retained: `A=10=` has three lines, with a blank third line. A trailing `~` creates a blank entry. Whitespace-only input has zero entries. One input may contain differing field counts per entry. Limits are **16 entries, four fields each**. Exceeding either limit invalidates the entire data set: count becomes zero and overflow becomes one, rather than dropping data silently. Correcting the selected line clears the error automatically.

Atlas mode requires a channel output, `overlay=false`, `value=none` and `format="{line}"`. It sets shader-owned positioning and omits controls for wrapping, guides, horizontal alignment, Text X/Y and numeric value. Defaults for ordinary `layout=text` are unchanged. Invalid atlas options produce conversion errors.

## GLSL interface

Include these exact fallbacks, in this order, before any callers:

```glsl
float TextEntryCount()
{
    return 0.0;
}

float TextDataOverflow()
{
    return 0.0;
}

float TextFieldCount(float entry)
{
    return 0.0;
}

vec4 TextField(vec2 uv, float entry, float field)
{
    return vec4(0.0);
}
```

The converter requires exactly one of each documented fallback and replaces them in MainShader. Argument names and fallback bodies are part of this contract. Entry/field indices are zero-based floats and are floored. Counts are numeric metadata, not new ZGE sliders. The converter binds `textAtlasInfo` and `textAtlasCounts0..3`; those names are reserved and must not be declared in source GLSL.

`TextField(uv, entry, field)` returns the selected field as RGBA. Local UV `(0,0)` is top-left; `(1,1)` is bottom-right. Invalid indices and UVs outside 0..1 return transparent black. Use this helper for every sample, including blur/outline taps, so sampling cannot bleed into neighboring cells. `TextFieldCount()` returns zero for an invalid entry. Guard positive entry count before using modulo or division, and handle `TextDataOverflow()>0.5` visibly.

The shader controls placement and animation, applying required scene controls once, centered at Position=0.5 and normal Size=0.5. Do not use the ordinary `TextOverlayUV()` paragraph-packing transform. Source fields are independently centered and fitted into fixed cells; long text shrinks to fit and never wraps. Font Size controls source glyph size up to the fit limit.

Internally the atlas is 2048x1024, four entry columns by four entry groups, with four 512x64 field rows per entry. The sampled interior is 507x59 pixels, with transparent padding/scissoring. Match that aspect ratio in the destination when exact glyph proportions matter. Counts use five numeric uniform bindings and no additional texture channels.

The plain ShaderToy fallbacks deliberately return empty data; they do not parse FL Studio text. The source remains single-pass GLSL, but live text appears only after conversion. Visual containers do not support text input.

## Asking the shader AI

Load the updated `samples/SystemPrompt.txt`, then ask:

> Create a structured text ticker. Read one selected FL Studio Text line, split entries on ~ and fields on =, display name/value/change as stacked lines, scroll horizontally and repeat. Preserve / as ordinary text. Use the supported text atlas contract.

## Validation

Run `node tests/text-atlas.test.js` for the emitted runtime parser, NanoVG drawing recorder, invalid input and all three converter templates. Run `python tests/text-atlas-gpu.test.py` with ModernGL installed for actual GLSL compilation, atlas addressing, boundaries and sample scrolling. These checks do not execute the native ZGE scripting compiler or installed NanoVG renderer.
