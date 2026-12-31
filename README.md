# Shadertoy to ZGameEditor converter. 

Current version: **2.4.0**, released **November 13, 2026**. The shared release
metadata in `version.js` displays the version and release date on both converter
pages. Update that file when releasing a new version.
The goal of this web app is an easy, one-shot conversion of Shadertoy shaders to ZGameEditor project files. Just paste in your Shadertoy code and it should spit out a fully functional .zgeproj file.

For those unaware, [ZGameEditor](https://www.zgameeditor.org/) is an open-source game engine. And it's also been fully integrated as an [FL Studio plugin](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/ZGameEditor%20Visualizer.htm), a very powerful composer for audio visualization.

ZGameEditor provides a built-in language for creating games, visualizations and more. But it also supports GLSL shaders and can handle a lot of Shadertoy code out-of-the-box. This converter aims to greatly simplify porting of shaders.

There is an [Online Converter](https://nfxbeats.github.io/shadertoy2zge/) that is usable right now without the need to copy this repository code for immediate conversions.

Other web apps can use the same conversion engine through the static
[JavaScript API](API.md), including an ES module entry point for GitHub Pages.

## What it does currently
- Adds user provided Shadertoy code into the appropriate spot in a template.
- Ensures texture calls are replaced with ZGE's texture2D.
- Enables access to the current Feedback video texture.
- Enables access to Image Src drop-down texture.
- Enables access to audio spectrum FFT data for audio reactive shaders
- Supports host tempo synchronization through `TempoBeats()` and `// ZGETempo`. See [TEMPO.md](TEMPO.md) for the AI creator contract and ShaderToy fallback.
- Supports polyphonic MIDI note velocity and sustain through `MidiNoteVelocity()` and `// ZGEMidi`. Single-channel mode adds a MIDI Channel dropdown; opt-in `channels=1,2` receives independent channels together for different colors or behavior. See [MIDI.md](MIDI.md) for the shader AI contract and piano keyboard sample.
- Supports opt-in beat-timestamped MIDI history through `history=16` and `MidiNoteHistory(note, beatsAgo)`, allowing single-pass falling notes to continue after release without image feedback. See [MIDI.md](MIDI.md) and the local `samples/fallingnotes.txt` example.
- Supports structured text tickers with `layout=atlas`: `~` separates entries and `=` separates independently sampled lines. Optional leading `{1}`..`{4}` tags select per-field shader palette slots through `TextFieldPalette()`. See [TEXT-ATLAS.md](TEXT-ATLAS.md) for the sample, AI contract and limits.
- Supports independent audio buffer modes `0..5`, including full FFT spectrum history for scrolling spectrograms. See [AUDIO.md](AUDIO.md) for every mode, required controls, and history configuration.
- Supports ZGEContainer visual feedback passes, including the Acrylic clock sample. The initial implementation accepts buffer-to-buffer inputs; see [VISUAL-BUFFERS.md](VISUAL-BUFFERS.md) for supported metadata, storage and limitations.

## How to use
- Find a usable shadertoy shader such as this [LED Spectrum](https://www.shadertoy.com/view/NfVGD1).
- Copy the shadertoy code into the [online converter](https://nfxbeats.github.io/shadertoy2zge/)
- Set the appropriate GLSL version and iChannel sources
- Click Convert to convert the code
- Click Download ZGE Project to download the .zgeproj file.
- Place the .zgeproj file into a folder for ZGE effects 

Example Screenshot:

![Example usage](/converter-example.png)

### Finding your ZGE Folder
To use these ZGE Effects, you must copy them into the folder "**User Data Folder**\ZGameEditor Visualizer\Effects".

NOTE: The **"User Data Folder"** may differ depending on OS, username and custom settings.

You can find your User Data Folder in FL Studio under Options->File Settings. Look for the section labelled **"User Data Folder"**

For example my User Data Folder is "D:\ImageLineData" so my location would be "D:\ImageLineData\ZGameEditor Visualizer\Effects"

## Comment-Based Data Extraction
The converter extracts metadata from special comment lines in your shader code:

- **`// Title: [name]`** - Sets the project title (used in download filename)
- **`// Author: [name]`** - Sets the project author (stored in ZGE project metadata and use for credit on the Export dialog.)
- **`// Comment: [text]`** - Adds a comment to the shader component in ZGE MainShader (not visible, just stored)
- **`/* ZGEHelp: ... */`** - Adds multiline effect help to the root application, shown by Visualizer's **Show help for this effect** command. See [EFFECT-HELP.md](EFFECT-HELP.md).
- **`// ZGEdelta`** - Adds a Speed slider that controls animation speed
- **`// ZGETextOverlay`** - Adds a configurable NanoVG text overlay with font, HSL color, text, size, and position controls. See [TEXT-OVERLAY.md](TEXT-OVERLAY.md).
- **`// iChannelN: Feedback`** - Assigns `iChannelN` to the ZGE feedback texture.
- **`// iChannelN: ImageSrc`** (also **`Image Src`**) - Assigns `iChannelN` to the layer's Image Src texture.
- **`// iChannelN: FFT`** - Assigns `iChannelN` to the host FFT spectrum.
- **`// iChannelN: Text`** - Assigns `iChannelN` to the generated text texture. See [ICHANNEL-MAPPINGS.md](ICHANNEL-MAPPINGS.md) for the full syntax and a paste-ready system prompt addition.

Example usage:
```
// Title: Rainbow Vortex
// Author: CreativeCoder
// Comment: A mesmerizing color-changing effect
// ZGEdelta
// iChannel0: Feedback
// iChannel1: Image Src
```
- Extracts any float variable declarations prefixed with ZGE (ex: ZGEtimeFactor, ZGEratio), adds them as uniforms and creates respective parameters to adjust their values.
- Extracts bool variable declarations prefixed with ZGE (ex: ZGEEnableEffect, ZGEInvert), adds them as float uniforms (0.0/1.0) and creates checkbox controls in ZGE.
- If keyword **ZGEdelta** is included in any comments, a Speed slider will be added that will adjust deltaTime so as to speed up or reverse time for graphic processing.
- Provides a download link of the resulting project via data uri.

## A note about iChannel Sources
ShaderToy allows for up to 4 textures to be used. These textures are called iChannel0, iChannel1, iChannel2, and iChannel3. 

FL Studio definitions:
- None: Ignores the channel and does not create a texture or shader binding.
- Internal: Creates a square ZGE bitmap named after the original `iChannel` and a distinctly named material texture with an `Internal` suffix (for example, `iChannel3Internal`). Its size can be set to 256x256, 512x512, or 1024x1024. The shader remains wired to that texture, which can be edited or replaced in ZGameEditor.
- Feedback: This is the scene that the ZGE shader is layered above. You ShaderToy code should use this as a background layer.
- Image Src: This is the image source drop down on the ZGE layer properties.
- Audio Spectrum (FFT): Binds FL Studio's host-populated `SpecBandArray` directly to the selected `iChannel` as a shader texture. Shadertoy spectrum reads such as `texture(iChannel2, vec2(frequency, 0.0)).x` work without an intermediate bitmap. This source supplies the FFT spectrum row only; Shadertoy's waveform data row is not provided. See [AUDIO.md](AUDIO.md) for details on how to make audio reactive compatible shaders
- AudioArray (Waveform / PCM): `// iChannelN: PCM` or `// iChannelN: Waveform` automatically selects and locks this source. Binds FL Studio's raw `AudioArray` to the selected channel, including `iChannel2`. Read signed waveform samples from the red component at `y = 0.0`. This is a separate source from FFT, with interleaved stereo samples; it does not emulate Shadertoy's combined FFT/waveform texture. See [AUDIO.md](AUDIO.md).

You can define any valid iChannel source using the iChannel Source dropdown. A shader that demonstrates texture inputs can be seen here:
https://www.shadertoy.com/view/WXtcDf 

All four sources can be assigned declaratively in shader comments:

```glsl
// iChannel0: Feedback
// iChannel1: ImageSrc
// iChannel2: FFT
// iChannel3: Text
```

The converter detects these directives case-insensitively, displays the corresponding channel rows, selects and locks their source dropdowns, and uses the assignments during conversion. A shader may assign at most one channel each to Feedback and Text. Text creates the default renderer or uses a matching `ZGETextOverlay` directive. Duplicate assignments, unsupported source names, and conflicting text channels stop conversion with an error. Channels without directives remain manually configurable. See [ICHANNEL-MAPPINGS.md](ICHANNEL-MAPPINGS.md) for source aliases, validation, and prompt instructions.

Audio Reactive Demo:
https://www.shadertoy.com/view/NfVGD1


## Extraction of float and bool variables

The tool will attempt to extract variables defined as floats or bools, with the prefix ZGE, in order to use them as uniforms that can be adjusted in ZGameEditor.

### Float Variables
For example:
```
float ZGEspeed = 2.0; // Range: 0.0, 4.0
float ZGErandomness = 0.5; // Range 0.0, 2.0
```

It extracts those variables at the float definitions, removing the respective lines from the shader code since those definitions will be added as uniforms instead. It then adds those variables as uniforms.

For example, it adds the above variables as uniforms in the shader code:
```
uniform float ZGEspeed;
uniform float ZGErandomness;
```

It then adds those variables as parameters in ZGameEditor along with formulas to normalize the slider values based on specified Ranges.

### Boolean Variables
For example:
```
bool ZGEInvertColors = true;
bool ZGEShowGrid = false;
```

Booleans are stored as floats (0.0 = false, 1.0 = true) and automatically receive a checkbox control in ZGE. Use them in shaders with comparisons like `if (ZGEInvertColors > 0.5)`.

See [BOOLEANS.md](BOOLEANS.md) for detailed documentation on boolean parameters.

### Tags
You can add content following the @ symbol in variable definitions so that separators or other UI controls can be added within ZGE.

For example:
```
float ZGEimgSrcMix = 0.0;
float ZGEGamma = 1.0; // Range: 0.0, 3.0 @separator
float ZGEShape = 0.0; // @list: "Triangle", "Square", "Circle" @separator
```

The `@separator` tag is added to the variable declaration so that ZGE adds a separator prior to the parameter. Boolean parameters automatically receive the `@checkbox` tag.

For new named-choice controls, prefer `@list1000` with quote-enclosed,
comma-separated values:

```glsl
float ZGEShape = 0.001; // @list1000: "Triangle", "Square", "Circle" @separator
```

The choices use fixed values `0.000`, `0.001`, and `0.002`. The second choice
is selected by the default above. Decode inside the shader with:

```glsl
int listIndex1000(float value, int itemCount) {
    if (itemCount <= 1) return 0;
    float idx = floor(clamp(value, 0.0, 1.0) * 1000.0 + 0.5);
    return int(clamp(idx, 0.0, float(itemCount - 1)));
}
```

Append new items and update the decoding item count to keep existing indices
stable. Reordering items can still break automation. Put the list directive
before `@separator`; use decimal default literals and no custom range mapping.
The converter preserves the declared tag, labels and normalized value, and
does not rewrite the shader's index-decoding logic. Widget styling and step
buttons are controlled by Visualizer.

Existing `@list` controls remain supported with their original encoding.
Do not migrate them by changing only the tag; defaults, decoding, and saved
automation also need to be considered. For example:

```glsl
float ZGEShape = 0.0; // @list: "Triangle", "Square", "Circle"
```

When `@list` is used:
- It must always come before `@separator`
- the parameter remains a `float` uniform in GLSL,
- list labels are written to ParamHelp metadata as `@list: "..."`,
- and values remain normalized (`0..1`) 

For the example above, the three item shader-side values are interpreted as:
- `0.0` = Triangle
- `0.333...` = Square
- `0.666...` = Circle

To avoid rounding issues, I recommend you convert the float value to a discrete integer index value in your glsl comparisons. 

From the example definition above, I would use helper function like this:

```
// Convert normalized list value [0..1] to stable index [0..N-1]
int listIndex(float value, int itemCount) {
    // Guard for invalid counts
    if (itemCount <= 1) return 0;
    // Quantize normalized value into discrete bin
    int idx = int(floor(value * float(itemCount) + 0.5));
    // Clamp to legal range
    return clamp(idx, 0, itemCount - 1);
}

// example use of helper function 
int shapeIndex = listIndex(ZGEShape, 3);

if (shapeIndex == 0) {
    // Triangle
} else if (shapeIndex == 1) {
    // Square
} else {
    // Circle (index 2)
}
```

In the code repository, see `test_params.glsl` for a working example.


## Examples

The following are examples from Shadertoy that have been successfully converted to ZGE projects.

- Lacquer: https://www.shadertoy.com/view/M3jGDR
- Film Scratches: https://www.shadertoy.com/view/X3sGWl
- Displace Ooze: https://www.shadertoy.com/view/MXB3zK
- LED Array (audio): https://www.shadertoy.com/view/NfVGD1
