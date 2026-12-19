# Effect help

Put one named block comment after the shader header and preserved attribution:

```glsl
/* ZGEHelp:
Displays a five-octave piano keyboard with velocity-sensitive key colors.

Setup: match MIDI Out's port to Visualizer's MIDI input port, then choose
the matching MIDI Channel on this effect.
Controls: Size scales the keyboard; Position X/Y move it.
*/
```

For a visual container, put the single help block inside Common after its
Title/Author and attribution. Do not repeat it in Buffer or Image sections.

The converter extracts the plain text, preserves its line breaks and puts it
in the root `ZApplication` Comment property. In Visualizer, right-click and
choose **Show help for this effect**. No rendering code or UI parameters are
needed. This is separate from `// Comment:`, which retains its existing role
as the MainShader component comment. It does not use the host text-entry array.

Use the exact `/* ZGEHelp:` opener and close with `*/` on its own line.
Write ordinary text without a leading `*` on each line. Common indentation
and surrounding blank lines are removed. Empty, duplicate or unclosed help
blocks stop conversion with a clear error; omitting help remains supported.
Do not place `*/` inside the help text, because it ends the GLSL comment.

The entire block is removed from shader processing before other metadata is
read, so examples in help cannot accidentally create parameters or configure
input channels. XML special characters and CDATA terminators are handled
when generating the application comment. Existing shader and asset comments
are preserved; no help block means no change to the template's application help.

## Instructions for the shader AI

Include exactly one help block for every newly created effect. Aim for 40–100
words, usually three to six short lines or paragraphs:

- State what the effect displays or does in one sentence.
- Include input setup only when needed: Image Src, feedback, FFT/PCM, text,
  or MIDI routing, using the actual configuration of this effect.
- Explain only the most important or unusual controls and any relevant limits.
- Use the actual display names of controls and documented behavior.

Do not invent inputs, controls, capabilities or help directives. Do not include
GLSL, XML, HTML or implementation details in the help body. Treat it as user
instructions, not an on-screen text overlay. Keep existing headers, attribution
and existing help when modifying shaders; update help only as needed to match
requested changes. Existing shaders without a help block still convert normally.
