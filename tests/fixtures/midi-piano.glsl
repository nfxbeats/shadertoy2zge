// Title: MIDI Piano Keyboard
// Author: NFX
// Comment: Five-octave keyboard, MIDI notes 36-95. Velocity colors held keys.
// ZGEMidi: version=1 channel=1

// Conversion contract: keep this exact helper signature. The converter replaces
// its body with a live 128-note MIDI array binding and generates OnMidiMessage.
// Shadertoy has no native MIDI input: its fallback is an unlit keyboard.
float MidiNoteVelocity(float note)
{
    return 0.0;
}

float ZGESize = 0.5;
float ZGEPositionX = 0.5;
float ZGEPositionY = 0.5;

float pianoWhitePitch(float whiteIndex)
{
    float octave = floor(whiteIndex / 7.0);
    float key = mod(whiteIndex, 7.0);
    float semitone = 0.0;
    if (key > 0.5) semitone = 2.0;
    if (key > 1.5) semitone = 4.0;
    if (key > 2.5) semitone = 5.0;
    if (key > 3.5) semitone = 7.0;
    if (key > 4.5) semitone = 9.0;
    if (key > 5.5) semitone = 11.0;
    return 36.0 + octave * 12.0 + semitone;
}

float pianoRect(vec2 p, vec2 center, vec2 halfSize, float aa)
{
    vec2 d = abs(p - center) - halfSize;
    return 1.0 - smoothstep(-aa, aa, max(d.x, d.y));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord)
{
    float sizeCtrl = clamp(ZGESize, 0.0, 1.0);
    float positionXCtrl = clamp(ZGEPositionX, 0.0, 1.0);
    float positionYCtrl = clamp(ZGEPositionY, 0.0, 1.0);
    float sceneScale = exp2((sizeCtrl - 0.5) * 4.0);
    float screenHeight = max(iResolution.y, 1.0);
    float aspect = iResolution.x / screenHeight;
    vec2 p = (fragCoord - 0.5 * iResolution.xy) / screenHeight;
    p -= vec2((positionXCtrl - 0.5) * aspect, positionYCtrl - 0.5);
    p /= sceneScale;

    // Fit the default keyboard inside either portrait or landscape viewports.
    float width = min(1.65, aspect * 0.92);
    float height = min(0.42, width * 0.42);
    float keyWidth = width / 35.0;
    float aa = 1.1 / (screenHeight * sceneScale);
    vec3 color = vec3(0.018, 0.025, 0.042);
    float frame = pianoRect(p, vec2(0.0), vec2(width * 0.5 + 0.014, height * 0.5 + 0.014), aa);
    color = mix(color, vec3(0.11, 0.14, 0.19), frame);

    float whiteIndex = clamp(floor((p.x + width * 0.5) / keyWidth), 0.0, 34.0);
    float whiteX = -width * 0.5 + (whiteIndex + 0.5) * keyWidth;
    float velocity = clamp(MidiNoteVelocity(pianoWhitePitch(whiteIndex)), 0.0, 1.0);
    float whiteMask = pianoRect(p, vec2(whiteX, 0.0), vec2(keyWidth * 0.465, height * 0.5), aa);
    float shading = clamp((p.y + height * 0.5) / height, 0.0, 1.0);
    vec3 whiteColor = mix(vec3(0.76, 0.80, 0.85), vec3(0.97, 0.98, 1.0), shading);
    vec3 litWhite = mix(vec3(0.06, 0.39, 0.63), vec3(0.12, 0.94, 1.0), velocity);
    whiteColor = mix(whiteColor, litWhite, step(0.001, velocity));
    color = mix(color, whiteColor, whiteMask);

    // Black keys sit at the boundaries after C, D, F, G and A, above whites.
    for (int i = 0; i < 35; i++)
    {
        float key = mod(float(i), 7.0);
        if (key < 1.5 || (key > 2.5 && key < 5.5))
        {
            float x = -width * 0.5 + (float(i) + 1.0) * keyWidth;
            float blackHeight = height * 0.62;
            float blackY = height * 0.5 - blackHeight * 0.5;
            float blackMask = pianoRect(p, vec2(x, blackY), vec2(keyWidth * 0.30, blackHeight * 0.5), aa);
            if (blackMask > 0.0)
            {
                float blackVelocity = clamp(MidiNoteVelocity(pianoWhitePitch(float(i)) + 1.0), 0.0, 1.0);
                vec3 blackColor = mix(vec3(0.025, 0.035, 0.05), vec3(0.13, 0.16, 0.20), shading);
                vec3 litBlack = mix(vec3(0.46, 0.12, 0.04), vec3(1.0, 0.56, 0.10), blackVelocity);
                blackColor = mix(blackColor, litBlack, step(0.001, blackVelocity));
                color = mix(color, blackColor, blackMask);
            }
        }
    }
    fragColor = vec4(color, 1.0);
}
