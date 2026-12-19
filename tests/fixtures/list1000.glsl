// Title: List Encoding Test
// Author: NFX
float ZGESize = 0.5;
float ZGEPositionX = 0.5;
float ZGEPositionY = 0.5;
float ZGEShape = 0.001; // @list1000: "Circle", "Square", "Last item" @separator
float ZGELegacy = 0.666666667; // @list: "First", "Second", "Third"

int listIndex1000(float value, int itemCount)
{
    if (itemCount <= 1) return 0;
    float idx = floor(clamp(value, 0.0, 1.0) * 1000.0 + 0.5);
    return int(clamp(idx, 0.0, float(itemCount - 1)));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord)
{
    float sizeCtrl = clamp(ZGESize, 0.0, 1.0);
    float xCtrl = clamp(ZGEPositionX, 0.0, 1.0);
    float yCtrl = clamp(ZGEPositionY, 0.0, 1.0);
    float shapeCtrl = clamp(ZGEShape, 0.0, 1.0);
    float legacyCtrl = clamp(ZGELegacy, 0.0, 1.0);
    vec2 p = (fragCoord - iResolution.xy * 0.5) / max(iResolution.y, 1.0);
    p -= vec2(xCtrl - 0.5, yCtrl - 0.5);
    p /= exp2((sizeCtrl - 0.5) * 4.0);
    int shapeIdx = listIndex1000(shapeCtrl, 3);
    int legacyIdx = int(clamp(floor(legacyCtrl * 3.0 + 0.5), 0.0, 2.0));
    float mask = 1.0 - step(0.25, max(abs(p.x), abs(p.y)));
    fragColor = vec4(vec3(float(shapeIdx) / 4.0, float(legacyIdx) / 4.0, 0.1) * mask, 1.0);
}
