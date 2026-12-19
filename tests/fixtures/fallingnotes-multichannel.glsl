// Title: MIDI Falling Notes Piano
// Author: NFX
// ZGEMidi: version=1 channels=1,2 history=16
// ZGETempo: version=1 source=host fallbackBpm=120

/* ZGEHelp:
Displays glowing falling MIDI notes above an 88-key piano, with flares and sparks on keyboard contact.

Setup: match both MIDI Out ports to Visualizer's MIDI input port. Send chords on Channel 1 (cyan/blue) and melody on Channel 2 (orange). Both channels are received together; overlapping colors blend. No feedback input is needed.
Notes spawn on Note On, continue after release, and reach the keyboard after Fall Time; contact is delayed relative to the original audio.
Controls: Size scales the scene; Position X/Y move it. Fall Time defaults to four beats (one bar in 4/4). The last 16 events per pitch per channel are retained.
*/

float ZGESize = 0.5;
float ZGEPositionX = 0.5;
float ZGEPositionY = 0.5;
float ZGEFallTime = 0.002; // @list1000: "1 Beat", "2 Beats", "1 Bar", "2 Bars", "4 Bars" @separator

int listIndex1000(float value, int itemCount)
{
    if (itemCount <= 1) return 0;
    float idx = floor(clamp(value, 0.0, 1.0) * 1000.0 + 0.5);
    return int(clamp(idx, 0.0, float(itemCount - 1)));
}

float TempoBeats()
{
    return iTime * (120.0 / 60.0);
}

float MidiNoteVelocity(float channel, float note)
{
    return 0.0;
}

// ZGE records note intervals in beats; the Shadertoy fallback is intentionally silent.
float MidiNoteHistory(float channel, float note, float beatsAgo)
{
    return 0.0;
}

const float KEY_TOP = 0.22;
const float NUM_WHITE = 52.0;
const float NON_CORE_CAP = 0.30;

float hash21(vec2 p)
{
    vec2 q = fract(p * vec2(123.34, 456.21));
    q += dot(q, q + 45.32);
    return fract(q.x * q.y);
}

float fallBeatsFromIndex(int idx)
{
    if (idx == 0)
    {
        return 1.0;
    }
    if (idx == 1)
    {
        return 2.0;
    }
    if (idx == 2)
    {
        return 4.0;
    }
    if (idx == 3)
    {
        return 8.0;
    }
    return 16.0;
}

int whiteMidiFromIndex(int wIdx)
{
    float wf = float(wIdx) + 5.0;
    int oct = int(floor(wf / 7.0));
    int stepInOct = int(floor(wf - float(oct) * 7.0 + 0.5));
    int semi = 0;
    if (stepInOct == 1)
    {
        semi = 2;
    }
    else if (stepInOct == 2)
    {
        semi = 4;
    }
    else if (stepInOct == 3)
    {
        semi = 5;
    }
    else if (stepInOct == 4)
    {
        semi = 7;
    }
    else if (stepInOct == 5)
    {
        semi = 9;
    }
    else if (stepInOct == 6)
    {
        semi = 11;
    }
    return 12 + oct * 12 + semi;
}

int blackMidiAtBoundary(int wLeft)
{
    if (wLeft < 0 || wLeft > 50)
    {
        return -1;
    }
    float wf = float(wLeft) + 5.0;
    int oct = int(floor(wf / 7.0));
    int stepInOct = int(floor(wf - float(oct) * 7.0 + 0.5));
    if (stepInOct == 2 || stepInOct == 6)
    {
        return -1;
    }
    return whiteMidiFromIndex(wLeft) + 1;
}

vec3 noteColor(int midi, float channel)
{
    return channel < 1.5 ? vec3(0.08, 0.65, 1.0) : vec3(1.0, 0.34, 0.06);
}

vec3 keyColor(int midi)
{
    float fallCtrl = clamp(ZGEFallTime, 0.0, 1.0);
    float delay = fallBeatsFromIndex(listIndex1000(fallCtrl, 5));
    float a = MidiNoteHistory(1.0, float(midi), delay) > 0.0 ? 1.0 : 0.0;
    float b = MidiNoteHistory(2.0, float(midi), delay) > 0.0 ? 1.0 : 0.0;
    return (noteColor(midi, 1.0) * a + noteColor(midi, 2.0) * b) / max(a + b, 1.0);
}

float sampleNoteCore(vec2 scenePos, int midi, float scale, vec2 posOffset, float fallStep, float spawnH, float channel)
{
    if (midi < 21 || midi > 108 || scenePos.y > 1.0 || scenePos.y <= KEY_TOP)
    {
        return 0.0;
    }
    float fallTimeCtrl = clamp(ZGEFallTime, 0.0, 1.0);
    float fallBeats = fallBeatsFromIndex(listIndex1000(fallTimeCtrl, 5));
    float beatsAgo = (1.0 - scenePos.y) / (1.0 - KEY_TOP) * fallBeats;
    return MidiNoteHistory(channel, float(midi), beatsAgo) > 0.0 ? 1.0 : 0.0;
}

float sampleChannelKeyHit(float centerX, int midi, float scale, vec2 posOffset, float fallStep, float spawnH, vec2 res, float channel)
{
    if (midi < 21 || midi > 108) return 0.0;
    float fallTimeCtrl = clamp(ZGEFallTime, 0.0, 1.0);
    float fallBeats = fallBeatsFromIndex(listIndex1000(fallTimeCtrl, 5));
    // Keyboard contact uses the exact travel delay, not a nearby framebuffer pixel.
    return MidiNoteHistory(channel, float(midi), fallBeats) > 0.0 ? 1.0 : 0.0;
}

float sampleKeyHit(float centerX, int midi, float scale, vec2 posOffset, float fallStep, float spawnH, vec2 res)
{
    return max(sampleChannelKeyHit(centerX, midi, scale, posOffset, fallStep, spawnH, res, 1.0),
               sampleChannelKeyHit(centerX, midi, scale, posOffset, fallStep, spawnH, res, 2.0));
}

vec3 evalChannelBarContribution(
    vec2 p,
    float wx,
    float centerWx,
    float halfW,
    int midi,
    float scale,
    vec2 posOffset,
    float fallStep,
    float spawnH,
    float capOff,
    float aaX,
    vec2 res,
    out float isCoreOut, float channel)
{
    isCoreOut = 0.0;
    if (midi < 21 || midi > 108)
    {
        return vec3(0.0);
    }

    float dx = abs(wx - centerWx) - halfW;
    if (dx > 1.45)
    {
        return vec3(0.0);
    }

    float centerX = centerWx / NUM_WHITE;
    float act = sampleNoteCore(vec2(centerX, p.y), midi, scale, posOffset, fallStep, spawnH, channel);
    float keyHit = sampleChannelKeyHit(centerX, midi, scale, posOffset, fallStep, spawnH, res, channel);
    vec3 col = noteColor(midi, channel);

    float nearContact = exp(-max(p.y - KEY_TOP, 0.0) * 14.0);
    float noteHighlight = keyHit * mix(0.35, 1.0, nearContact);

    if (act > 0.5 && dx <= aaX)
    {
        float actAbove = sampleNoteCore(vec2(centerX, p.y + capOff), midi, scale, posOffset, fallStep, spawnH, channel);
        float actBelow = (p.y - capOff <= KEY_TOP)
            ? act
            : sampleNoteCore(vec2(centerX, p.y - capOff), midi, scale, posOffset, fallStep, spawnH, channel);
        float edgeX = smoothstep(0.0, 0.14, -dx);
        float rimX = 1.0 - edgeX;
        float rimTop = (p.y < 1.0 - spawnH && actAbove < 0.5) ? 1.0 : 0.0;
        float rimBot = (p.y > KEY_TOP + capOff && actBelow < 0.5) ? 1.0 : 0.0;
        float rim = clamp(max(rimX, max(rimTop, rimBot)), 0.0, 1.0);

        float interior = mix(0.90, 0.99, noteHighlight);
        float shade = mix(interior, 1.0, rim);
        vec3 coreCol = col * shade;

        float whiteMix = rim * mix(0.34, 0.58, noteHighlight) + keyHit * exp(-max(p.y - KEY_TOP, 0.0) * 32.0) * 0.68;
        coreCol = mix(coreCol, vec3(0.97, 1.0, 1.0), clamp(whiteMix, 0.0, 0.85));

        isCoreOut = 1.0;
        return coreCol;
    }

    if (act > 0.5 && dx > 0.0)
    {
        float glowBoost = mix(1.0, 1.35, noteHighlight);
        float glow = exp(-dx * 3.0) * 0.24 * glowBoost;
        return min(col * glow, vec3(0.28));
    }

    if (dx <= 0.22)
    {
        float upA = sampleNoteCore(vec2(centerX, p.y + capOff * 0.9), midi, scale, posOffset, fallStep, spawnH, channel);
        float dnA = (p.y - capOff * 0.9 <= KEY_TOP)
            ? 0.0
            : sampleNoteCore(vec2(centerX, p.y - capOff * 0.9), midi, scale, posOffset, fallStep, spawnH, channel);
        float actNear = max(upA, dnA);
        if (actNear > 0.5)
        {
            float vGlow = exp(-max(dx, 0.0) * 3.6) * mix(0.18, 0.26, noteHighlight);
            return col * vGlow;
        }
    }

    return vec3(0.0);
}

vec3 evalBarContribution(vec2 p, float wx, float centerWx, float halfW, int midi,
    float scale, vec2 posOffset, float fallStep, float spawnH, float capOff, float aaX, vec2 res, out float isCoreOut)
{
    float coreA = 0.0;
    float coreB = 0.0;
    vec3 a = evalChannelBarContribution(p, wx, centerWx, halfW, midi, scale, posOffset, fallStep, spawnH, capOff, aaX, res, coreA, 1.0);
    vec3 b = evalChannelBarContribution(p, wx, centerWx, halfW, midi, scale, posOffset, fallStep, spawnH, capOff, aaX, res, coreB, 2.0);
    isCoreOut = max(coreA, coreB);
    if (isCoreOut > 0.5) return (a * coreA + b * coreB) / max(coreA + coreB, 1.0);
    return min(a + b, vec3(NON_CORE_CAP));
}

vec3 evalChannelSparks(vec2 p, float wx, float centerWx, int midi, float hit, float channel)
{
    if (hit < 0.5 || midi < 21 || midi > 108)
    {
        return vec3(0.0);
    }
    float localY = p.y - KEY_TOP;
    if (localY < 0.0 || localY > 0.28)
    {
        return vec3(0.0);
    }
    float localX = (wx - centerWx) * 1.35;
    if (abs(localX) > 2.0)
    {
        return vec3(0.0);
    }

    vec3 col = noteColor(midi, channel);
    float fadeY = exp(-localY * 12.0);
    float flareX = exp(-abs(localX) * 1.75);
    float lipBurst = exp(-localY * 65.0) * exp(-abs(localX) * 1.45);
    vec3 glow = col * (fadeY * flareX * 0.24) + mix(col, vec3(1.0), 0.78) * lipBurst * 0.28;

    float sparkSum = 0.0;
    for (int i = 0; i < 8; i++)
    {
        float fi = float(i);
        float seed = float(midi) * 13.7 + fi * 7.31;
        float speed = 1.15 + hash21(vec2(seed, 1.1)) * 1.65;
        float cycle = fract(iTime * speed + hash21(vec2(seed, 2.3)));
        float burstIdx = floor(iTime * speed + fi);
        float sx = (hash21(vec2(seed, burstIdx)) - 0.5) * (1.0 + cycle * 0.7);
        float sy = cycle * 0.21;
        float dist = length(vec2((localX - sx) * 0.42, (localY - sy) * 6.0));
        float dotFade = (1.0 - cycle) * exp(-dist * 15.0);
        sparkSum += dotFade;
    }

    vec3 sparkCol = mix(col, vec3(1.0), 0.52) * min(sparkSum * 0.28, 0.28);
    return min(glow + sparkCol, vec3(NON_CORE_CAP));
}

vec3 evalSparks(vec2 p, float wx, float centerWx, int midi, float hit)
{
    if (hit < 0.5) return vec3(0.0);
    float fallCtrl = clamp(ZGEFallTime, 0.0, 1.0);
    float delay = fallBeatsFromIndex(listIndex1000(fallCtrl, 5));
    float a = MidiNoteHistory(1.0, float(midi), delay) > 0.0 ? 1.0 : 0.0;
    float b = MidiNoteHistory(2.0, float(midi), delay) > 0.0 ? 1.0 : 0.0;
    return min(evalChannelSparks(p, wx, centerWx, midi, a, 1.0) +
               evalChannelSparks(p, wx, centerWx, midi, b, 2.0), vec3(NON_CORE_CAP));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord)
{
    vec2 res = iResolution.xy;
    vec2 uv = fragCoord / res;

    float sizeCtrl = clamp(ZGESize, 0.0, 1.0);
    float posXCtrl = clamp(ZGEPositionX, 0.0, 1.0);
    float posYCtrl = clamp(ZGEPositionY, 0.0, 1.0);
    float fallTimeCtrl = clamp(ZGEFallTime, 0.0, 1.0);

    float scale = sizeCtrl <= 0.5
        ? mix(0.25, 1.0, sizeCtrl * 2.0)
        : mix(1.0, 2.0, (sizeCtrl - 0.5) * 2.0);
    vec2 posOffset = vec2(posXCtrl - 0.5, posYCtrl - 0.5) * 2.0;

    int fallTimeIdx = listIndex1000(fallTimeCtrl, 5);
    float fallBeats = fallBeatsFromIndex(fallTimeIdx);

    float rollHeight = 1.0 - KEY_TOP;

    vec2 p = (uv - vec2(0.5) - posOffset) / scale + vec2(0.5);

    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0)
    {
        fragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
    }

    // Geometry is evaluated from timestamped note intervals, independent of frame rate.
    float fallStep = 0.0;
    float spawnH = 0.0;
    float capOff = max(0.012, 4.0 / (res.y * scale));

    float wx = p.x * NUM_WHITE;
    int wIdx = int(floor(wx));
    wIdx = int(clamp(float(wIdx), 0.0, 51.0));
    float localW = wx - float(wIdx);

    float aaX = max(0.01, NUM_WHITE / (res.x * scale));

    vec3 finalCol = vec3(0.0);

    if (p.y > KEY_TOP)
    {
        float bgGrad = smoothstep(KEY_TOP, 1.0, p.y);
        vec3 bgCol = mix(vec3(0.006, 0.025, 0.072), vec3(0.004, 0.012, 0.045), bgGrad);

        float gx = abs(fract(p.x * 13.0) - 0.5);
        float gy = abs(fract((p.y - KEY_TOP) / rollHeight * 8.0) - 0.5);
        float gridX = 1.0 - smoothstep(0.485, 0.50, gx);
        float gridY = 1.0 - smoothstep(0.488, 0.50, gy);
        float grid = max(1.0 - gridX, 1.0 - gridY);
        bgCol += vec3(0.012, 0.032, 0.068) * grid;

        vec3 coreCol = vec3(0.0);
        float hasCore = 0.0;
        vec3 glowAcc = vec3(0.0);

        for (int dw = -1; dw <= 1; dw++)
        {
            int cw = wIdx + dw;
            if (cw >= 0 && cw <= 51)
            {
                int wMidi = whiteMidiFromIndex(cw);
                float isC = 0.0;
                vec3 bCol = evalBarContribution(
                    p, wx, float(cw) + 0.5, 0.26, wMidi,
                    scale, posOffset, fallStep, spawnH, capOff, aaX, res, isC);
                if (isC > 0.5)
                {
                    coreCol = bCol;
                    hasCore = 1.0;
                }
                else
                {
                    glowAcc += bCol;
                }
            }
        }

        for (int db = -1; db <= 1; db++)
        {
            int bLeft = wIdx + db;
            int bMidi = blackMidiAtBoundary(bLeft);
            if (bMidi >= 21)
            {
                float isC = 0.0;
                vec3 bCol = evalBarContribution(
                    p, wx, float(bLeft) + 1.0, 0.21, bMidi,
                    scale, posOffset, fallStep, spawnH, capOff, aaX, res, isC);
                if (isC > 0.5)
                {
                    coreCol = bCol;
                    hasCore = 1.0;
                }
                else
                {
                    glowAcc += bCol;
                }
            }
        }

        vec3 sparkAcc = vec3(0.0);
        if (p.y < KEY_TOP + 0.28)
        {
            int wMidi = whiteMidiFromIndex(wIdx);
            float wHit = sampleKeyHit((float(wIdx) + 0.5) / NUM_WHITE, wMidi, scale, posOffset, fallStep, spawnH, res);
            sparkAcc += evalSparks(p, wx, float(wIdx) + 0.5, wMidi, wHit);

            int bLeft = (localW < 0.5) ? (wIdx - 1) : wIdx;
            int bMidi = blackMidiAtBoundary(bLeft);
            if (bMidi >= 21)
            {
                float bHit = sampleKeyHit((float(bLeft) + 1.0) / NUM_WHITE, bMidi, scale, posOffset, fallStep, spawnH, res);
                sparkAcc += evalSparks(p, wx, float(bLeft) + 1.0, bMidi, bHit);
            }
        }

        if (hasCore > 0.5)
        {
            finalCol = coreCol;
        }
        else
        {
            float lipLine = exp(-(p.y - KEY_TOP) * 320.0);
            vec3 nonCore = bgCol + glowAcc + sparkAcc + vec3(0.14, 0.28, 0.52) * lipLine * 0.40;
            finalCol = min(nonCore, vec3(NON_CORE_CAP));
        }
    }
    else
    {
        float ky = p.y / KEY_TOP;
        int wMidi = whiteMidiFromIndex(wIdx);
        float wHit = sampleKeyHit((float(wIdx) + 0.5) / NUM_WHITE, wMidi, scale, posOffset, fallStep, spawnH, res);

        float whiteShade = mix(0.84, 0.98, smoothstep(0.0, 0.85, ky));
        whiteShade *= mix(0.86, 1.0, smoothstep(0.0, 0.08, ky));
        float sep = smoothstep(0.0, 0.055, min(localW, 1.0 - localW));
        vec3 whiteCol = vec3(whiteShade) * mix(0.16, 1.0, sep);

        float topShadow = smoothstep(0.88, 1.0, ky);
        whiteCol *= mix(1.0, 0.68, topShadow);

        if (wHit > 0.5)
        {
            vec3 wActCol = keyColor(wMidi);
            vec3 litWhite = mix(wActCol * 0.85, wActCol * 1.15, ky);
            litWhite = mix(litWhite, vec3(0.96, 1.0, 1.0), smoothstep(0.85, 1.0, ky) * 0.62);
            whiteCol = litWhite * mix(0.35, 1.0, sep);
        }

        finalCol = whiteCol;

        int bLeft = (localW < 0.5) ? (wIdx - 1) : wIdx;
        int bMidi = blackMidiAtBoundary(bLeft);
        if (bMidi >= 21 && ky > 0.36)
        {
            float bx = wx - (float(bLeft) + 1.0);
            float bHalf = 0.295;
            if (abs(bx) < bHalf)
            {
                float bHit = sampleKeyHit((float(bLeft) + 1.0) / NUM_WHITE, bMidi, scale, posOffset, fallStep, spawnH, res);
                float edgeB = abs(bx) / bHalf;
                float bevel = smoothstep(0.68, 0.98, edgeB);
                float botCap = smoothstep(0.36, 0.44, ky);
                float sheen = mix(0.04, 0.22, smoothstep(0.45, 0.95, ky)) * (1.0 - bevel * 0.6);
                vec3 blackCol = vec3(sheen) * botCap;
                blackCol += vec3(0.16) * (1.0 - smoothstep(0.36, 0.42, ky));

                if (bHit > 0.5)
                {
                    vec3 bActCol = keyColor(bMidi);
                    vec3 litBlack = mix(bActCol * 0.58, bActCol * 1.12, smoothstep(0.36, 1.0, ky));
                    litBlack += bActCol * bevel * 0.28;
                    litBlack = mix(litBlack, vec3(0.96, 1.0, 1.0), smoothstep(0.88, 1.0, ky) * 0.62);
                    blackCol = litBlack;
                }
                finalCol = blackCol;
            }
            else if (abs(bx) < bHalf + 0.06)
            {
                finalCol *= 0.68;
            }
        }

        if (wHit > 0.5)
        {
            vec3 wCol = keyColor(wMidi);
            float flare = exp(-(1.0 - ky) * 18.0) * exp(-abs(localW - 0.5) * 2.6);
            finalCol += mix(wCol, vec3(1.0), 0.76) * flare * 1.45;
        }
        if (bMidi >= 21)
        {
            float bHit = sampleKeyHit((float(bLeft) + 1.0) / NUM_WHITE, bMidi, scale, posOffset, fallStep, spawnH, res);
            if (bHit > 0.5)
            {
                float bx = wx - (float(bLeft) + 1.0);
                vec3 bCol = keyColor(bMidi);
                float flare = exp(-(1.0 - ky) * 20.0) * exp(-abs(bx) * 4.0);
                finalCol += mix(bCol, vec3(1.0), 0.80) * flare * 1.60;
            }
        }

        float topRim = smoothstep(0.97, 1.0, ky);
        finalCol *= mix(1.0, 0.35, topRim);
    }

    fragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}