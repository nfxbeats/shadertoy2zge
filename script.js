const inputCodeElement = document.getElementById('inputCode');
const iChannelConfigDiv = document.getElementById('ichannelConfig');
const templateSelect = document.getElementById('templateSelect');

// Function to dynamically create iChannel dropdowns
function createIChannelDropdowns() {
    const channelOptions = [
        { value: 'none', text: 'None' },
        { value: 'feedback', text: 'Feedback' },
        { value: 'bitmap1', text: 'Image Src' },
        { value: 'audio_spectrum', text: 'Audio Spectrum (FFT)' },
        { value: 'audio_waveform', text: 'AudioArray (Waveform / PCM)' },
        { value: 'text_overlay', text: 'Text Render' },
        { value: 'internal', text: 'Internal' }
        // { value: 'bitmap2_new', text: 'Source2 (Nova Textura)' },
        // { value: 'bitmap3_new', text: 'Source3 (Nova Textura)' },
        // { value: 'bitmap4_new', text: 'Source4 (Nova Textura)' }
    ];
    const internalTextureSizes = [256, 512, 1024];

    for (let i = 0; i < 4; i++) {
        // Create row div
        const rowDiv = document.createElement('div');
        rowDiv.id = `ichannel${i}Row`;
        rowDiv.style.display = 'none';
        rowDiv.style.marginBottom = '5px';

        // Create label
        const label = document.createElement('label');
        label.htmlFor = `ichannel${i}Source`;
        label.textContent = `iChannel${i} Source:`;
        rowDiv.appendChild(label);

        // Create select
        const select = document.createElement('select');
        select.id = `ichannel${i}Source`;

        // Add options
        channelOptions.forEach(option => {
            const optionElement = document.createElement('option');
            optionElement.value = option.value;
            optionElement.textContent = option.text;
            select.appendChild(optionElement);
        });

        rowDiv.appendChild(select);

        // Internal textures can be generated at one of several square sizes.
        const sizeContainer = document.createElement('span');
        sizeContainer.id = `ichannel${i}SizeContainer`;
        sizeContainer.style.display = 'none';
        sizeContainer.style.marginLeft = '10px';

        const sizeLabel = document.createElement('label');
        sizeLabel.htmlFor = `ichannel${i}Size`;
        sizeLabel.textContent = ' Size: ';
        sizeContainer.appendChild(sizeLabel);

        const sizeSelect = document.createElement('select');
        sizeSelect.id = `ichannel${i}Size`;
        internalTextureSizes.forEach(size => {
            const optionElement = document.createElement('option');
            optionElement.value = size;
            optionElement.textContent = size;
            sizeSelect.appendChild(optionElement);
        });
        sizeContainer.appendChild(sizeSelect);
        rowDiv.appendChild(sizeContainer);

        select.addEventListener('change', () => {
            sizeContainer.style.display = select.value === 'internal' ? 'inline' : 'none';
        });

        iChannelConfigDiv.appendChild(rowDiv);
    }
}

// Create iChannel dropdowns on page load
createIChannelDropdowns();

// Function to populate template selector
async function populateTemplateSelector() {
    // Known templates (you can add new ones here manually)
    const knownTemplates = [
        { value: 'templates/basic.zgeproj', text: 'Basic' },
        { value: 'templates/basic_120.zgeproj', text: 'Basic GLSL 120' },
        { value: 'templates/basic_130.zgeproj', text: 'Basic GLSL 130' }
    ];

    // Add known templates
    knownTemplates.forEach(template => {
        const option = document.createElement('option');
        option.value = template.value;
        option.textContent = template.text;
        templateSelect.appendChild(option);
    });

    // Set default to basic.zgeproj if it exists
    if (knownTemplates.some(t => t.value === 'templates/basic.zgeproj')) {
        templateSelect.value = 'templates/basic.zgeproj';
    }
}

// Populate template selector on page load
populateTemplateSelector();

// Function to show/hide iChannel config rows based on input code
function updateIChannelVisibility() {
    let code = inputCodeElement.value;
    if (typeof EffectHelp !== 'undefined') {
        try { code = EffectHelp.extract(code).source; }
        catch (_) { code = ''; } // The Convert action reports malformed help blocks.
    }
    const isVisualContainer = /^\s*\/\/\s*ZGEContainer\b/m.test(code);
    const channelConfig = IChannelMapping.resolveIChannelMappings(code, TextOverlay);
    const overlayConfig = channelConfig.textOverlay;
    const textRenderChannel = overlayConfig ? TextOverlay.outputChannel(overlayConfig.options) : null;
    const commentMappings = channelConfig.assignments;
    for (let i = 0; i < 4; i++) {
        const row = document.getElementById(`ichannel${i}Row`);
        const source = document.getElementById(`ichannel${i}Source`);
        if (row) {
            if (!isVisualContainer && (code.includes(`iChannel${i}`) || i === textRenderChannel || commentMappings.has(i))) {
                row.style.display = 'block';
            } else {
                row.style.display = 'none';
            }
            if (source) {
                if (i === textRenderChannel) {
                    source.value = 'text_overlay';
                    source.disabled = true;
                    source.title = 'Reserved by ZGETextOverlay output';
                } else if (commentMappings.has(i)) {
                    source.value = commentMappings.get(i);
                    source.disabled = true;
                    source.title = `Assigned by // iChannel${i}: ${IChannelMapping.sourceLabel(source.value)}`;
                } else {
                    if (source.value === 'text_overlay') source.value = 'none';
                    source.disabled = false;
                    source.title = '';
                }
                const sizeContainer = document.getElementById(`ichannel${i}SizeContainer`);
                if (sizeContainer) sizeContainer.style.display = source.value === 'internal' ? 'inline' : 'none';
            }
        }
    }
}

// Add event listener to inputCode textarea
inputCodeElement.addEventListener('input', updateIChannelVisibility);

// Call it once on page load in case there's pre-filled code (e.g. browser refresh)
updateIChannelVisibility();

let notificationTimeout; // To manage hiding the notification bar

// Helper function for notifications
function displayNotification(message, type = 'info') { // type can be 'info', 'warning', 'error'
    const notification = document.getElementById('notification');
    
    // Append new message
    const messageElement = document.createElement('div');
    messageElement.textContent = message;
    messageElement.className = `notification-message notification-${type}`; // Add classes for styling
    notification.appendChild(messageElement);

    notification.classList.remove('hidden'); // Make sure it's visible

    // Clear previous timeout if exists
    if (notificationTimeout) {
        clearTimeout(notificationTimeout);
    }

    // Set timeout to hide the notification bar after a delay
    notificationTimeout = setTimeout(() => {
        notification.classList.add('hidden');
        notification.innerHTML = ''; // Clear messages when hiding
    }, 7000); // Increased time for warnings, and clears all messages
}


const pasteCodeButton = document.getElementById('pasteCodeButton');
if (pasteCodeButton) {
    pasteCodeButton.addEventListener('click', async function() {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
            displayNotification('Clipboard access is unavailable. Click the code editor and press Ctrl+V (Cmd+V on Mac) to paste manually.', 'error');
            return;
        }

        pasteCodeButton.disabled = true;
        try {
            const code = await navigator.clipboard.readText();
            if (!code.trim()) {
                displayNotification('The clipboard contains no code. Copy your shader and try again.', 'warning');
                return;
            }
            inputCodeElement.value = code;
            inputCodeElement.dispatchEvent(new Event('input', { bubbles: true }));
            inputCodeElement.focus();
            inputCodeElement.setSelectionRange(0, 0);
            inputCodeElement.scrollTop = 0;
            inputCodeElement.scrollLeft = 0;
        } catch (error) {
            displayNotification('Could not read the clipboard. Allow clipboard access in your browser, or select all code in the editor and paste manually.', 'error');
        } finally {
            pasteCodeButton.disabled = false;
        }
    });
}

document.getElementById('convertButton').addEventListener('click', async function() {
    // Clear previous notifications
    const notification = document.getElementById('notification');
    notification.innerHTML = ''; // Clear content
    notification.classList.add('hidden'); // Hide it
    if (notificationTimeout) {
        clearTimeout(notificationTimeout); // Clear any pending timeout
    }

    let visualContainer = null;
    let sourceWithoutHelp = inputCodeElement.value;
    let effectHelp = null;
    try {
        if (typeof EffectHelp !== 'undefined') {
            const extracted = EffectHelp.extract(sourceWithoutHelp);
            sourceWithoutHelp = extracted.source;
            effectHelp = extracted.help;
        } else if (/\/\*\s*ZGEHelp\s*:/.test(sourceWithoutHelp)) throw new Error('Effect help module is not loaded. Reload the converter.');
        if (typeof VisualBuffers !== 'undefined') visualContainer = VisualBuffers.parse(sourceWithoutHelp);
        else if (/ZGEContainer/.test(inputCodeElement.value)) throw new Error('Visual buffer module is not loaded. Reload the converter.');
    } catch (error) {
        document.getElementById('outputCode').value = '';
        const download = document.getElementById('downloadButton');
        if (download) download.setAttribute('href', '#');
        displayNotification(`Error: ${error.message}`, 'error');
        return;
    }
    const rawInputCode = visualContainer
        ? visualContainer.common + '\n' + visualContainer.image.code
        : sourceWithoutHelp;
    const commentMappings = IChannelMapping.resolveIChannelMappings(rawInputCode, TextOverlay);
    const textOverlay = commentMappings.textOverlay;
    if (textOverlay) {
        textOverlay.warnings.forEach(message => displayNotification(`Warning: ${message}`, 'warning'));
    }
    commentMappings.warnings.forEach(message => displayNotification(`Warning: ${message}`, 'warning'));
    if (commentMappings.errors.length > 0) {
        document.getElementById('outputCode').value = '';
        const download = document.getElementById('downloadButton');
        if (download) download.setAttribute('href', '#');
        displayNotification(`Error: ${commentMappings.errors.join(' ')}`, 'error');
        return;
    }
    // Analyze the untouched source: later parameter extraction and compatibility
    // rewrites can remove or alter the helper declarations and their call sites.
    const audioMarkers = analyzeAudioMarkers(rawInputCode);
    const audioConfigurationErrors = audioMarkers.errors;
    if (audioConfigurationErrors.length > 0) {
        displayNotification(`Error: ${audioConfigurationErrors.join(' ')}`, 'error');
        return;
    }
    const audioBufferSuffixes = [
        ...(audioMarkers.usesLegacyAudioBuffer ? [''] : []),
        ...audioMarkers.orderedBuffers.map(buffer => buffer.id),
    ];
    let zgedelta = false; // Flag for ZGEDelta speed parameter
    let title = "ZGEshader"; // Default shader title
    let author = "Shader author"; // Default shader author
    let comment = ""; // Default shader comment
    const ZGEvars = []; // Array to store ZGE custom parameters
    let textOverlayZGEIndex = null;
    let finalOutputCode = ""; // Store the final output code for download/copy
    
    // Automatically convert texture() to texture2D() for ZGE compatibility
    const processedInputCode = rawInputCode.replaceAll('texture(', 'texture2D(');

    // 1. Extract ZGE custom parameters, title, author, and zgedelta flag
    // Also build the initial shader code string for ZGE uniforms and the main shader body.
    let zgeUniformDeclarationsString = "";
    let userShaderBody = "";
    const lines = processedInputCode.split('\n');

    // Note: NOT using /g flag since we process one line at a time
    const zgeVarRegex = /(float|bool) ZGE(\w+)\s*=\s*([^;]+);(?:\s*\/\/\s*Range:\s*(-?[0-9]+\.?[0-9]*),\s*(-?[0-9]+\.?[0-9]*))?(?:.*?\s*@(.+))?/;

    function parseZGETags(tagsRaw) {
        const parsed = {
            plainTags: [],
            listItems: undefined,
            listTag: undefined,
        };

        if (!tagsRaw) {
            return parsed;
        }

        let remaining = tagsRaw.trim();

        // Keep each list's encoding: @list uses index/count; @list1000 uses index/1000.
        const listPattern = /(?:^|\s)@?(list1000|list):\s*((?:"[^"]*"\s*(?:,\s*"[^"]*"\s*)*))/i;
        const listMatch = remaining.match(listPattern);
        if (listMatch) {
            const quotedItems = Array.from(listMatch[2].matchAll(/"([^"]*)"/g)).map((m) => m[1]);
            if (quotedItems.length > 0) {
                parsed.listItems = quotedItems;
                parsed.listTag = listMatch[1].toLowerCase();
            }

            const listMatchStart = listMatch.index ?? 0;
            remaining = (remaining.substring(0, listMatchStart) + ' ' + remaining.substring(listMatchStart + listMatch[0].length)).trim();
        }

        parsed.plainTags = remaining
            .split(/\s+/)
            .map(tag => tag.replace(/^@+/, '').trim())
            .filter(tag => tag.length > 0);

        return parsed;
    }

    let lineMatches;

    lines.forEach(function(line) {
        let lineIsZGEVar = false;
        if (textOverlay && textOverlayZGEIndex === null && /^\s*\/\/\s*ZGETextOverlay\b/i.test(line)) {
            textOverlayZGEIndex = ZGEvars.length;
        }
        // Check for ZGE variable definitions using the regex
        lineMatches = line.match(zgeVarRegex);
        if (lineMatches) {
            const varType = lineMatches[1]; // 'float' or 'bool'
            const varId = lineMatches[2];
            const varValue = lineMatches[3].trim();
            const rangeFrom = lineMatches[4] ? lineMatches[4].trim() : undefined;
            const rangeTo = lineMatches[5] ? lineMatches[5].trim() : undefined;
            const tagsRaw = lineMatches[6] ? lineMatches[6].trim() : undefined;
            const parsedTags = parseZGETags(tagsRaw);
            
            // Booleans are stored as floats in ZGE (0.0 or 1.0)
            zgeUniformDeclarationsString += `uniform float ZGE${varId};\n`;
            
            // Auto-add @checkbox tag for bool types if not already present
            if (varType === 'bool' && !parsedTags.plainTags.includes('checkbox')) {
                parsedTags.plainTags.push('checkbox');
            }
            
            ZGEvars.push({
                id: varId,
                type: varType,
                value: varValue,
                rangeFrom: rangeFrom,
                rangeTo: rangeTo,
                tagsRaw: tagsRaw,
                tags: parsedTags.plainTags,
                listItems: parsedTags.listItems,
                listTag: parsedTags.listTag,
            });
            lineIsZGEVar = true; // This line is a ZGE var, so don't add to userShaderBody
        }

        // Extract Title, Author, Comment, ZGEDelta from comments
        if (line.includes("//")) {
            const lcaseLine = line.toLowerCase();
            let titleIndex = lcaseLine.indexOf("title:");
            if (titleIndex !== -1) {
                title = line.substring(titleIndex + 6).trim(); // "title:".length is 6
                return; // Don't add this comment line to userShaderBody
            }
            let authorIndex = lcaseLine.indexOf("author:");
            if (authorIndex !== -1) {
                author = line.substring(authorIndex + 7).trim(); // "author:".length is 7
                return; // Don't add this comment line to userShaderBody
            }
            let commentIndex = lcaseLine.indexOf("comment:");
            if (commentIndex !== -1) {
                comment = line.substring(commentIndex + 8).trim(); // "comment:".length is 8
                return; // Don't add this comment line to userShaderBody
            }
            let zgedeltaIndex = lcaseLine.indexOf("zgedelta");
            if (zgedeltaIndex !== -1) {
                zgedelta = true;
                return; // Don't add this comment line to userShaderBody
            }
        }
        if (!lineIsZGEVar) {
            userShaderBody += line + '\n';
        }
    });

    if (textOverlay && textOverlayZGEIndex === null) textOverlayZGEIndex = ZGEvars.length;
    const textOverlayParamCount = textOverlay ? TextOverlay.parameterLabels(textOverlay.options).length : 0;
    function parameterArrayIndexForZGE(index) {
        const deltaOffset = zgedelta ? 1 : 0;
        const textOffset = textOverlay && index >= textOverlayZGEIndex ? textOverlayParamCount : 0;
        return deltaOffset + index + textOffset;
    }
    
    // Notify if no ZGE parameters found (can be done after parsing all lines)
    if (ZGEvars.length === 0) {
        displayNotification('Info: No custom shader parameters (e.g., float ZGEmyVar = 1.0;) were found in your code. If you expected parameters, please check the syntax.', 'info');
    }
    const audioParameterErrors = validateAudioBufferParameters(audioMarkers.orderedBuffers, ZGEvars.map(param => param.id));
    if (audioParameterErrors.length > 0) {
        displayNotification(`Error: ${audioParameterErrors.join(' ')}`, 'error');
        return;
    }

    // 2. Fetch and process the ZGE project template
    const selectedTemplate = templateSelect.value;
    try {
        const response = await fetch(selectedTemplate);
        if (!response.ok) {
            // More specific error for network vs file not found (though fetch API blurs this)
            throw new Error(`Network response was not ok: ${response.status} ${response.statusText}`);
        }
        let templateXMLText = await response.text();

        // 3. iChannel Processing: Determine necessary iChannel uniforms and material textures
        // TWO-PASS APPROACH: Ensures feedback is always assigned to the lowest channel
        let iChannelUniformsDeclaration = ""; // For shader code
        let materialTexturesXMLString = "";   // For ZGEP <Textures>
        let newBitmapsXMLString = "";         // For ZGEP <Content> if new bitmaps are needed
        let audioShaderVariablesXMLString = ""; // Binds FL Studio's spectrum array as sampler2D uniforms
        let usesAudioSpectrum = false;
        let usesAudioWaveform = false;
        const definedBitmapResources = new Set(); // Track new bitmaps to avoid duplicates

        // FIRST PASS: Collect all active iChannels and their configurations
        const activeChannels = [];
        const textOverlayChannel = textOverlay ? TextOverlay.outputChannel(textOverlay.options) : null;
        for (let i = 0; i < 4; i++) {
            if (visualContainer) continue; // Pass-local inputs are generated by VisualBuffers.
            if (i === textOverlayChannel) {
                activeChannels.push({ originalIndex: i, selectedSource: 'text_overlay', internalSize: null });
                continue;
            }
            const iChannelRow = document.getElementById(`ichannel${i}Row`);
            // Check if the iChannel UI is visible (meaning iChannelN was detected in shader)
            if (commentMappings.assignments.has(i) || (iChannelRow && iChannelRow.style.display !== 'none')) {
                const selectedSource = commentMappings.assignments.get(i)
                    || document.getElementById(`ichannel${i}Source`).value;
                if (selectedSource !== "none") {
                    activeChannels.push({
                        originalIndex: i,
                        selectedSource: selectedSource,
                        internalSize: selectedSource === "internal"
                            ? parseInt(document.getElementById(`ichannel${i}Size`).value, 10)
                            : null
                    });
                }
            }
        }

        const feedbackChannels = activeChannels.filter(channel => channel.selectedSource === 'feedback');
        if (feedbackChannels.length > 1) {
            const channelNames = feedbackChannels.map(channel => `iChannel${channel.originalIndex}`).join(', ');
            throw new Error(`Only one iChannel can use Feedback. Select a different source for ${channelNames}.`);
        }

        // SORT: Place feedback first, then all other textures
        activeChannels.sort((a, b) => {
            if (a.selectedSource === "feedback" && b.selectedSource !== "feedback") return -1;
            if (a.selectedSource !== "feedback" && b.selectedSource === "feedback") return 1;
            return a.originalIndex - b.originalIndex; // Maintain original order for non-feedback
        });

        // SECOND PASS: Assign to slots sequentially and generate declarations
        let nextMaterialSlot = 0;
        activeChannels.forEach(channel => {
            const newSlotIndex = nextMaterialSlot;
            if (channel.selectedSource !== 'audio_spectrum' && channel.selectedSource !== 'audio_waveform') nextMaterialSlot++;
            const tex = newSlotIndex + 1;
            const builtinName = `tex${tex}`;
            // Keep the shader-facing channel name stable even when ZGE texture
            // slots are compacted or reordered (for example, iChannel3 -> tex1).
            const uniformName = `iChannel${channel.originalIndex}`;
            const selectedSource = channel.selectedSource;

            if (selectedSource === "audio_spectrum" || selectedSource === "audio_waveform") {
                // ValueArrayRef exposes a ZGE Array to GLSL as a 2D texture. Keep the
                // Shadertoy uniform name so it does not consume a Material texture slot.
                iChannelUniformsDeclaration += `uniform sampler2D ${uniformName};\n`;
                const arrayName = selectedSource === 'audio_waveform' ? 'AudioArray' : 'SpecBandArray';
                audioShaderVariablesXMLString += `        <ShaderVariable VariableName="${uniformName}" ValueArrayRef="${arrayName}"/>\n`;
                if (selectedSource === 'audio_waveform') usesAudioWaveform = true;
                else usesAudioSpectrum = true;
            } else {
                iChannelUniformsDeclaration += `uniform sampler2D ${uniformName};\nuniform sampler2D ${builtinName};\n#define ${uniformName} ${builtinName}\n`;
            }
            
            let textureResourceName; // Name of the bitmap resource in ZGEP
            switch (selectedSource) {
                case "internal":
                    // Create a concrete ZGE texture for the channel. Name the
                    // bitmap after the original iChannel uniform, and give the
                    // material binding a distinct name as required by ZGE.
                    textureResourceName = uniformName;
                    materialTexturesXMLString += `        <MaterialTexture Name="${uniformName}Internal" Texture="${textureResourceName}" TexCoords="1" TextureSlot="${newSlotIndex}"/>\n`;
                    if (!definedBitmapResources.has(textureResourceName)) {
                        const internalSize = [256, 512, 1024].includes(channel.internalSize) ? channel.internalSize : 256;
                        newBitmapsXMLString += `    <Bitmap Name="${textureResourceName}" Width="${internalSize}" Height="${internalSize}"><Producers><BitmapCells CellStyle="5"/></Producers></Bitmap>\n`;
                        definedBitmapResources.add(textureResourceName);
                    }
                    break;
                case "feedback":
                    // This refers to ZGE's built-in feedback mechanism.
                    // The template already contains <MaterialTexture Name="FeedbackMaterialTexture" ... />.
                    // We link the shader's iChannelN uniform to this existing "FeedbackMaterialTexture".
                    textureResourceName = "FeedbackMaterialTexture";
                    materialTexturesXMLString += `        <MaterialTexture Name="${textureResourceName}" TexCoords="1" TextureSlot="${newSlotIndex}"/>\n`;
                    break;
                case "bitmap1":
                    // This refers to a predefined "Bitmap1" in the template.
                    textureResourceName = "Bitmap1";
                    materialTexturesXMLString += `        <MaterialTexture Name="${uniformName}" Texture="${textureResourceName}" TexCoords="1" TextureSlot="${newSlotIndex}"/>\n`;
                    break;
                case "bitmap2_new":
                case "bitmap3_new":
                case "bitmap4_new":
                    // User wants to create a new texture resource.
                    const n = parseInt(selectedSource.charAt(6)); // e.g., "bitmap2_new" -> 2
                    textureResourceName = `Bitmap${n}_custom`; // e.g., Bitmap2_custom
                    materialTexturesXMLString += `        <MaterialTexture Name="${uniformName}" Texture="${textureResourceName}" TexCoords="1" TextureSlot="${newSlotIndex}"/>\n`;
                    if (!definedBitmapResources.has(textureResourceName)) {
                        newBitmapsXMLString += `    <Bitmap Name="${textureResourceName}" Width="256" Height="256"><Producers><BitmapCells CellStyle="5"/></Producers></Bitmap>\n`;
                        definedBitmapResources.add(textureResourceName);
                    }
                    break;
                case "text_overlay":
                    materialTexturesXMLString += `        <MaterialTexture Name="TextOverlayMaterialTexture" RenderTarget="TextOverlayRenderTarget" TexCoords="1" TextureSlot="${newSlotIndex}"/>\n`;
                    break;
                case "audio_spectrum":
                case "audio_waveform":
                    // Audio arrays are bound through Shader.UniformVariables rather
                    // than Material.Textures, so no MaterialTexture is required.
                    break;
            }
        });

        // The semantic audio helpers are independent of user-selected iChannels.
        // Both may coexist: SpecBandArray is the current host FFT and AudioBuffer
        // is converter-owned persistent state.
        if (audioMarkers.usesAudioFFT || audioBufferSuffixes.length > 0) {
            usesAudioSpectrum = true;
            iChannelUniformsDeclaration += 'uniform sampler2D AudioFFTSampler;\n';
            audioShaderVariablesXMLString += '        <ShaderVariable VariableName="AudioFFTSampler" ValueArrayRef="SpecBandArray"/>\n';
        }
        audioBufferSuffixes.forEach(suffix => {
            iChannelUniformsDeclaration += `uniform sampler2D AudioBuffer${suffix}Sampler;\n`;
            audioShaderVariablesXMLString += `        <ShaderVariable VariableName="AudioBuffer${suffix}Sampler" ValueArrayRef="AudioBuffer${suffix}"/>\n`;
        });
        const historyBuffers = audioMarkers.orderedBuffers.filter(buffer => buffer.mode === 5);
        historyBuffers.forEach(buffer => {
            const name = `AudioBuffer${buffer.id}History`;
            const slot = (materialTexturesXMLString.match(/<MaterialTexture\b/g) || []).length;
            materialTexturesXMLString += `        <MaterialTexture Name="${name}Texture" RenderTarget="${name}Target" TexCoords="1" TextureSlot="${slot}"/>\n`;
            iChannelUniformsDeclaration += `uniform sampler2D tex${slot + 1};\n#define ${name}Sampler tex${slot + 1}\nuniform float ${name}Head;\nuniform float ${name}Count;\n`;
            audioShaderVariablesXMLString += `        <ShaderVariable VariableName="${name}Head" ValuePropRef="${name}Head"/>\n`;
            audioShaderVariablesXMLString += `        <ShaderVariable VariableName="${name}Count" ValuePropRef="${name}Count"/>\n`;
        });

        // 4. Prepare the final shader code for injection
        // Remove any hardcoded Shadertoy iChannel defines or old tex1/tex2 uniforms from user's shader body,
        // as these are now handled dynamically.
        userShaderBody = userShaderBody.replace(/uniform sampler2D tex1;\s*\n?/g, '');
        userShaderBody = userShaderBody.replace(/uniform sampler2D tex2;\s*\n?/g, '');
        userShaderBody = userShaderBody.replace(/#define iChannel0 tex1\s*\n?/g, '');
        userShaderBody = userShaderBody.replace(/#define iChannel1 tex2\s*\n?/g, '');

        // Keep the public function convention while routing each function to its
        // own ZGE array. These narrowly-shaped helpers intentionally replace only
        // the conventional float definitions (plus history's age argument),
        // never arbitrary call text.
        function replaceAudioHelperBody(code, name, sampler, history = null) {
            const ageArgument = history ? '(?:\\s*,\\s*float\\s+(\\w+))?' : '';
            const header = new RegExp(`\\bfloat\\s+${name}\\s*\\(\\s*float\\s+(\\w+)${ageArgument}\\s*\\)\\s*\\{`, 'g');
            const replacements = [];
            let match;
            while ((match = header.exec(code)) !== null) {
                const openBrace = header.lastIndex - 1;
                let depth = 1;
                let cursor = openBrace + 1;
                let quote = '';
                let lineComment = false;
                let blockComment = false;
                for (; cursor < code.length && depth; cursor++) {
                    const char = code[cursor];
                    const next = code[cursor + 1];
                    if (lineComment) { if (char === '\n') lineComment = false; continue; }
                    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; cursor++; } continue; }
                    if (quote) { if (char === quote && code[cursor - 1] !== '\\') quote = ''; continue; }
                    if (char === '/' && next === '/') { lineComment = true; cursor++; continue; }
                    if (char === '/' && next === '*') { blockComment = true; cursor++; continue; }
                    if (char === '"' || char === "'") { quote = char; continue; }
                    if (char === '{') depth++;
                    else if (char === '}') depth--;
                }
                if (!depth) replacements.push({ start: openBrace + 1, end: cursor - 1, arg: match[1], age: match[2] });
            }
            for (let i = replacements.length - 1; i >= 0; i--) {
                const replacement = replacements[i];
                const historyName = `${name}History`;
                const body = history && replacement.age
                    ? `\n    float historyAge = floor(clamp(${replacement.age}, 0.0, ${history.historyFrames - 1}.0) + 0.5);\n    if (historyAge >= ${historyName}Count) return 0.0;\n    float historyRow = mod(${historyName}Head - historyAge + ${history.historyFrames}.0, ${history.historyFrames}.0);\n    return texture2D(${historyName}Sampler, vec2(clamp(${replacement.arg}, 0.0, 1.0), (historyRow + 0.5) / ${history.historyFrames}.0)).r;\n`
                    : `\n    return texture2D(${sampler}, vec2(clamp(${replacement.arg}, 0.0, 1.0), 0.0)).r;\n`;
                code = code.substring(0, replacement.start) + body + code.substring(replacement.end);
            }
            return code;
        }
        if (audioMarkers.usesAudioFFT || audioBufferSuffixes.length > 0) userShaderBody = replaceAudioHelperBody(userShaderBody, 'AudioFFT', 'AudioFFTSampler');
        audioBufferSuffixes.forEach(suffix => {
            userShaderBody = replaceAudioHelperBody(userShaderBody, `AudioBuffer${suffix}`, `AudioBuffer${suffix}Sampler`, historyBuffers.find(buffer => buffer.id === suffix));
        });

        // Shadertoy exports may include their own iChannel sampler declarations.
        // Remove declarations for channels managed above so each sampler is
        // declared exactly once in the generated shader.
        activeChannels.forEach(channel => {
            const channelUniformPattern = new RegExp(
                `uniform\\s+(?:(?:lowp|mediump|highp)\\s+)?sampler2D\\s+iChannel${channel.originalIndex}\\s*;\\s*\\n?`,
                'g'
            );
            userShaderBody = userShaderBody.replace(channelUniformPattern, '');
        });
        
        // Convert boolean-style conditionals to float comparisons for ZGE compatibility
        // This allows Shadertoy-style "if (ZGEBoolVar)" to work as "if (ZGEBoolVar > 0.5)"
        ZGEvars.forEach(function(param) {
            if (param.type === 'bool') {
                // Match patterns like: if (ZGEVarName) or if (!ZGEVarName) or while (ZGEVarName), etc.
                // Need to avoid matching function calls like ZGEVarName() or already converted ZGEVarName > 0.5
                const varName = 'ZGE' + param.id;
                
                // Positive condition: if (ZGEVar) -> if (ZGEVar > 0.5)
                // Matches: if (var), while (var), for (...;var;...), ternary ? var : 
                // Avoids: var(), var.x, var[, var >, var <, var =, var !, var &, var |
                const positiveRegex = new RegExp(
                    `\\b${varName}\\b(?!\\s*[><=!&|\\[\\.()])(?=\\s*[\\)\\?:;,])`,
                    'g'
                );
                userShaderBody = userShaderBody.replace(positiveRegex, `${varName} > 0.5`);
                
                // Negative condition: if (!ZGEVar) -> if (ZGEVar < 0.5)
                const negativeRegex = new RegExp(
                    `!\\s*${varName}\\b(?!\\s*[><=!&|\\[\\.()])`,
                    'g'
                );
                userShaderBody = userShaderBody.replace(negativeRegex, `${varName} < 0.5`);
            }
        });
        
        // Final shader code includes dynamic iChannel uniforms, ZGE var uniforms, and the processed user code.
        const finalShaderCode = iChannelUniformsDeclaration + zgeUniformDeclarationsString + userShaderBody;

        // 5. Modify the ZGEP template ('templateXMLText')
        // 5a. Remove old static texture uniforms and defines from the template's main shader section
        const fragmentShaderMarkerStart = "<FragmentShaderSource>\n<![CDATA[";
        const fragmentShaderMarkerEnd = "]]>\n      </FragmentShaderSource>";
        const fsStartIndex = templateXMLText.indexOf(fragmentShaderMarkerStart);
        const fsEndIndex = templateXMLText.indexOf(fragmentShaderMarkerEnd, fsStartIndex);

        if (fsStartIndex !== -1 && fsEndIndex !== -1) {
            let fsCode = templateXMLText.substring(fsStartIndex + fragmentShaderMarkerStart.length, fsEndIndex);
            // Remove template's default/old iChannel related lines
            fsCode = fsCode.replace(/uniform sampler2D tex1;\s*\n?/g, '');
            fsCode = fsCode.replace(/uniform sampler2D tex2;\s*\n?/g, '');
            fsCode = fsCode.replace(/#define iChannel0 tex1\s*\n?/g, '');
            fsCode = fsCode.replace(/#define iChannel1 tex2\s*\n?/g, '');
            templateXMLText = templateXMLText.substring(0, fsStartIndex + fragmentShaderMarkerStart.length) + fsCode + templateXMLText.substring(fsEndIndex);
        }
        
        // 5b. Replace/create the <Textures> section in <Material Name="mCanvas">
        const materialCanvasStart = '<Material Name="mCanvas" Shader="MainShader">';
        const materialCanvasEnd = '</Material>';
        // Using string literals for search; .search() can also take regex, but here it's literal.
        const texturesStartRegex = /<Textures>/; 
        const texturesEndRegex = /<\/Textures>/; 

        let materialStartIndex = templateXMLText.indexOf(materialCanvasStart);
        if (materialStartIndex !== -1) {
            let materialEndIndex = templateXMLText.indexOf(materialCanvasEnd, materialStartIndex);
            if (materialEndIndex !== -1) {
                // Extract the content between <Material ...> and </Material>
                let materialContent = templateXMLText.substring(materialStartIndex + materialCanvasStart.length, materialEndIndex);
                
                let texturesSectionStartIndex = materialContent.search(texturesStartRegex);
                let texturesSectionEndIndex = materialContent.search(texturesEndRegex);

                // Construct the new <Textures> section with dynamic iChannel mappings
                const newTexturesXMLSection = `\n      <Textures>\n${materialTexturesXMLString}      </Textures>\n    `;

                if (texturesSectionStartIndex !== -1 && texturesSectionEndIndex !== -1) {
                    // Replace existing <Textures> section
                    materialContent = materialContent.substring(0, texturesSectionStartIndex) + newTexturesXMLSection + materialContent.substring(texturesSectionEndIndex + "</Textures>".length);
                } else {
                    // Prepend <Textures> section if it doesn't exist (should be rare for this template)
                    materialContent = newTexturesXMLSection + materialContent; 
                }
                // Reconstruct templateXMLText with modified materialContent
                templateXMLText = templateXMLText.substring(0, materialStartIndex + materialCanvasStart.length) + materialContent + templateXMLText.substring(materialEndIndex);
            }
        }
        
        // 5c. Add new <Bitmap> resources to <Content>
        const contentEndMarker = '</Content>';
        const contentEndIndex = templateXMLText.lastIndexOf(contentEndMarker);
        if (contentEndIndex !== -1 && newBitmapsXMLString) {
            templateXMLText = templateXMLText.substring(0, contentEndIndex) + newBitmapsXMLString + templateXMLText.substring(contentEndIndex);
        }

        // FL Studio fills arrays with this exact name with its current FFT bins.
        // The array size is assigned by the host at runtime.
        if (usesAudioSpectrum && !templateXMLText.includes('<Array Name="SpecBandArray"')) {
            const parametersArrayMarker = '        <Array Name="Parameters"';
            templateXMLText = templateXMLText.replace(
                parametersArrayMarker,
                '        <Array Name="SpecBandArray"/>\n' + parametersArrayMarker
            );
        }

        if (usesAudioWaveform && !templateXMLText.includes('<Array Name="AudioArray"')) {
            const parametersArrayMarker = '        <Array Name="Parameters"';
            templateXMLText = templateXMLText.replace(
                parametersArrayMarker,
                '        <Array Name="AudioArray"/>\n' + parametersArrayMarker
            );
        }

        if (audioBufferSuffixes.length > 0) {
            const parametersArrayMarker = '        <Array Name="Parameters"';
            const audioBufferArrays = audioBufferSuffixes
                .filter(suffix => !templateXMLText.includes(`<Array Name="AudioBuffer${suffix}"`))
                .map(suffix => `        <Array Name="AudioBuffer${suffix}" Persistent="255"/>\n`)
                .join('');
            templateXMLText = templateXMLText.replace(parametersArrayMarker, audioBufferArrays + parametersArrayMarker);
            const historyResources = buildAudioHistoryResources(historyBuffers);
            templateXMLText = templateXMLText.replace('</Content>', `${historyResources.content}  </Content>`);
            templateXMLText = templateXMLText.replace(/(<OnRender>\s*)/, `$1${historyResources.render}`);

            const attackIndex = ZGEvars.findIndex(param => param.id === 'Attack');
            const decayIndex = ZGEvars.findIndex(param => param.id === 'Decay');
            const attackParamIndex = attackIndex >= 0 ? parameterArrayIndexForZGE(attackIndex) : -1;
            const decayParamIndex = decayIndex >= 0 ? parameterArrayIndexForZGE(decayIndex) : -1;
            const attackExpr = attackIndex >= 0 ? `1000.0 * Parameters[${attackParamIndex}] * Parameters[${attackParamIndex}]` : '0.0';
            const decayExpr = decayIndex >= 0 ? `1000.0 * Parameters[${decayParamIndex}] * Parameters[${decayParamIndex}]` : '0.0';
            const peakDecayIndex = ZGEvars.findIndex(param => param.id === 'PeakDecay');
            const trailsDecayIndex = ZGEvars.findIndex(param => param.id === 'TrailDecay');
            function audioParameterExpression(index) {
                if (index < 0) return '0.0';
                const parameter = ZGEvars[index];
                const control = `Parameters[${parameterArrayIndexForZGE(index)}]`;
                const min = Number(parameter.rangeFrom);
                const max = Number(parameter.rangeTo);
                return parameter.rangeFrom !== undefined && parameter.rangeTo !== undefined && Number.isFinite(min) && Number.isFinite(max)
                    ? `((${control}) * (${max} - ${min}) + ${min})`
                    : control;
            }
            const peakDecayExpr = audioParameterExpression(peakDecayIndex);
            const trailsDecayExpr = audioParameterExpression(trailsDecayIndex);
            const configuredBuffers = [
                ...(audioMarkers.usesLegacyAudioBuffer ? [{ id: '', mode: 1, source: 0 }] : []),
                ...audioMarkers.orderedBuffers,
            ];
            const bufferExpressions = {};
            for (const buffer of configuredBuffers.filter(buffer => buffer.mode === 1)) {
                function envelopeTimeExpression(id) {
                    const index = ZGEvars.findIndex(param => param.id === id);
                    if (index < 0) return '0.0';
                    const control = `Parameters[${parameterArrayIndexForZGE(index)}]`;
                    return `1000.0 * ${control} * ${control}`;
                }
                bufferExpressions[buffer.id] = {
                    attack: envelopeTimeExpression(buffer.attackParameter || 'Attack'),
                    decay: envelopeTimeExpression(buffer.decayParameter || 'Decay'),
                };
            }
            const bufferUpdate = buildAudioBufferUpdateCode(configuredBuffers, {
                attack: attackExpr,
                decay: decayExpr,
                peakDecay: peakDecayExpr,
                trailsDecay: trailsDecayExpr,
                buffers: bufferExpressions,
            });
            const onUpdateExpression = /(<OnUpdate>[\s\S]*?<Expression>\s*<!\[CDATA\[)/;
            templateXMLText = templateXMLText.replace(onUpdateExpression, `$1${bufferUpdate}`);
        }

        // 5d. Modify the shader tag to include comment if present
        if (comment) {
            const shaderTagPattern = '<Shader Name="MainShader">';
            const shaderTagWithComment = `<Shader Name="MainShader" Comment="${comment}">`;
            templateXMLText = templateXMLText.replace(shaderTagPattern, shaderTagWithComment);
        }

        // 5e. Splice the final prepared shader code into the template
        const shaderStartMarker = "//ShaderToy code start."; // Marker in template
        const shaderEndMarker = "//ShaderToy code end.";   // Marker in template
        if(templateXMLText.includes(shaderStartMarker) && templateXMLText.includes(shaderEndMarker)) {
            const startIndex = templateXMLText.indexOf(shaderStartMarker) -1; // Position before the marker line
            const endIndex = templateXMLText.indexOf(shaderEndMarker) + shaderEndMarker.length + 1; // Position after the marker line
            templateXMLText = templateXMLText.substring(0, startIndex) + '\n' + finalShaderCode + '\n' + templateXMLText.substring(endIndex);
        }

        // 5e. Update AuthorInfo in template
        const authorStr = '<Constant Name="AuthorInfo" Type="2"/>';
        const authorStrNew = `<Constant Name="AuthorInfo" Type="2" StringValue="${author}"/>`;
        templateXMLText = templateXMLText.replace(authorStr, authorStrNew);

        // 5f. Update Parameters SizeDim1 for ZGE custom variables
        const paramsSizeDimRegex = /<Array Name="Parameters" SizeDim1="(\d+)" Persistent="255">/;
        const textOverlayParameterStart = (zgedelta ? 1 : 0) + textOverlayZGEIndex;
        if (textOverlay && textOverlay.options.position === 'scene') {
            const positionXIndex = ZGEvars.findIndex(param => param.id === 'PositionX');
            const positionYIndex = ZGEvars.findIndex(param => param.id === 'PositionY');
            if (positionXIndex < 0 || positionYIndex < 0) {
                throw new Error('ZGETextOverlay position=scene requires ZGEPositionX and ZGEPositionY parameters.');
            }
            textOverlay.options.positionXParameter = parameterArrayIndexForZGE(positionXIndex);
            textOverlay.options.positionYParameter = parameterArrayIndexForZGE(positionYIndex);
        }
        const numParams = (zgedelta ? 1 : 0) + ZGEvars.length + textOverlayParamCount;
        const paramsSizeDimNew = `<Array Name="Parameters" SizeDim1="${numParams}" Persistent="255">`;
        templateXMLText = templateXMLText.replace(paramsSizeDimRegex, paramsSizeDimNew);
        
        // 5g. Generate and insert ShaderVariable XML for ZGE custom parameters
        let shaderVarsXMLString = '<ShaderVariable VariableName="iMouse" VariableRef="uMouse"/>\n';
        shaderVarsXMLString += audioShaderVariablesXMLString;
        ZGEvars.forEach(function(param, index) {
            let paramIndexInArray = parameterArrayIndexForZGE(index);
            let paramControlRef = `Parameters[${paramIndexInArray}]`;
            shaderVarsXMLString += '        '; // Indentation
            shaderVarsXMLString += `<ShaderVariable Name="ZGE${param.id}" VariableName="ZGE${param.id}" ValuePropRef="`;
            // Booleans don't need range remapping
            if (param.type === 'bool') {
                shaderVarsXMLString += paramControlRef;
            } else if (param.rangeFrom && param.rangeTo) {
                const min = parseFloat(param.rangeFrom);
                const max = parseFloat(param.rangeTo);
                if (isNaN(min) || isNaN(max) || (min === 0.0 && max === 1.0)) {
                    shaderVarsXMLString += paramControlRef;
                } else {
                    shaderVarsXMLString += `(((${paramControlRef} - 0.0) * (${max} - ${min})) / (1.0 - 0.0)) + ${min}`;
                }
            } else {
                shaderVarsXMLString += paramControlRef;
            }
            shaderVarsXMLString += '"/>\n';
        });
        templateXMLText = templateXMLText.replace('        <ShaderVariable VariableName="iMouse" VariableRef="uMouse"/>\n', shaderVarsXMLString);

        // 5h. Adjust Speed parameter if zgedelta is used
        if (zgedelta) {
            templateXMLText = templateXMLText.replace("float Speed=1.0;", "float Speed=(Parameters[0]-.5)*4.0;");
        }

        if (textOverlay) {
            templateXMLText = TextOverlay.injectTextOverlayXML(templateXMLText, textOverlay.options, textOverlayParameterStart);
        }
        if (historyBuffers.length > 0) {
            const reset = historyBuffers.map(buffer => `AudioBuffer${buffer.id}HistoryCount=0;AudioBuffer${buffer.id}HistoryClock=0;AudioBuffer${buffer.id}HistoryCapture=0;`).join('');
            const contextCallback = /void\s+OnGLContextChange\s*\(\s*\)\s*\{/;
            if (contextCallback.test(templateXMLText)) templateXMLText = templateXMLText.replace(contextCallback, `$&${reset}`);
            else templateXMLText = templateXMLText.replace('<Content>', `<Content>\n    <ZLibrary Comment="Reset audio history on graphics context change"><Source><![CDATA[void OnGLContextChange(){${reset}}]]></Source></ZLibrary>`);
        }

        // 6. Parameter Values Encoding (for CDATA block)
        // =================================================================
        function encodeFloatsToCompressedHex(floats) {
            // Ensure input is an array of numbers
            if (!Array.isArray(floats) || !floats.every(f => typeof f === 'number' && !isNaN(f))) {
                console.warn('encodeFloatsToCompressedHex: Input must be an array of valid numbers. Returning empty string.');
                displayNotification('Warning: Could not encode parameter values due to invalid input.', 'warning');
                return "789C"; // Minimal valid DEFLATE block (empty string)
            }
            if (floats.length === 0) {
                return "789C"; // Default for empty params, ZGE expects at least this
            }

            // Step 1 & 2: Convert the floats to an ArrayBuffer in IEEE 754 format
            const buffer = new ArrayBuffer(floats.length * 4); // 4 bytes per float
            const view = new DataView(buffer);
            floats.forEach((float, index) => {
                view.setFloat32(index * 4, float, true); // true for little endian
            });
        
            // Step 3: Compress the byte array using pako (DEFLATE)
            const compressed = pako.deflate(new Uint8Array(buffer));
        
            // Step 4: Convert the compressed data to a hexadecimal string
            return Array.from(compressed).map(b => b.toString(16).padStart(2, '0')).join('');
        }
        // create sizeDim1 array from i.values
        let scaledValues = [];
        if (zgedelta) {scaledValues.push(0.5);} // For ZGE Delta Speed control if enabled

        let scaledParamValues = []; // Values to be encoded for ZGEP
        if (zgedelta) {scaledParamValues.push(0.5);} // Default for ZGEDelta Speed control
        const scaledZGEValues = [];

        ZGEvars.forEach(function(param) {
            let originalValueFloat;
            
            // Handle boolean values
            if (param.type === 'bool') {
                const boolValue = param.value.toLowerCase();
                if (boolValue === 'true' || boolValue === '1' || boolValue === '1.0') {
                    originalValueFloat = 1.0;
                } else if (boolValue === 'false' || boolValue === '0' || boolValue === '0.0') {
                    originalValueFloat = 0.0;
                } else {
                    displayNotification(`Warning: Boolean parameter ZGE${param.id} has invalid value "${param.value}". Defaulting to false (0.0).`, 'warning');
                    originalValueFloat = 0.0;
                }
            } else {
                originalValueFloat = parseFloat(param.value);
            }
            
            let scaledValue; // This will be in the 0-1 range for ZGEP

            // Booleans don't need range scaling, they're already 0.0 or 1.0
            if (param.type === 'bool') {
                scaledValue = originalValueFloat; // Already 0.0 or 1.0
            } else if (param.rangeFrom !== undefined && param.rangeTo !== undefined) {
                let min = parseFloat(param.rangeFrom);
                let max = parseFloat(param.rangeTo);

                if (isNaN(min) || isNaN(max)) {
                    displayNotification(`Warning: Parameter ZGE${param.id} has invalid range values (Range: ${param.rangeFrom}, ${param.rangeTo}). Using original value ${originalValueFloat} clamped to 0-1.`, 'warning');
                    scaledValue = Math.max(0.0, Math.min(1.0, originalValueFloat)); // Clamp original value
                } else if (min === 0.0 && max === 1.0) {
                    // Value is declared as 0-1. Clamp if it's outside, but don't remap.
                    scaledValue = Math.max(0.0, Math.min(1.0, originalValueFloat));
                    if (originalValueFloat < 0.0 || originalValueFloat > 1.0) {
                         displayNotification(`Info: Parameter ZGE${param.id} (value: ${originalValueFloat.toFixed(3)}) was clamped to ${scaledValue.toFixed(1)} as its range is 0.0-1.0.`, 'info');
                    }
                } else { // Custom range defined, scale to 0-1
                    if (max === min) { // Avoid division by zero
                        scaledValue = (originalValueFloat >= min) ? 1.0 : 0.0;
                    } else {
                        scaledValue = (originalValueFloat - min) / (max - min);
                    }
                    // Clamp the result of scaling to ensure it's within 0-1 for ZGEP
                    if (scaledValue < 0.0 || scaledValue > 1.0) {
                        displayNotification(`Info: Parameter ZGE${param.id} (value: ${originalValueFloat.toFixed(3)}) was outside its defined range [${min}, ${max}]. Scaled value ${scaledValue.toFixed(3)} clamped to 0-1.`, 'info');
                        scaledValue = Math.max(0.0, Math.min(1.0, scaledValue));
                    }
                }
            } else { // No range/list defined, default target range is 0.0 to 1.0 for ZGEP
                if (originalValueFloat < 0.0 || originalValueFloat > 1.0) {
                    scaledValue = Math.max(0.0, Math.min(1.0, originalValueFloat));
                    displayNotification(`Warning: Parameter ZGE${param.id} (value: ${originalValueFloat.toFixed(3)}) was clamped to ${scaledValue.toFixed(1)} as no custom range was set (defaulting to 0-1 for ZGEP).`, 'warning');
                } else {
                    scaledValue = originalValueFloat;
                }
            }
            scaledZGEValues.push(isNaN(scaledValue) ? 0.0 : +scaledValue); // Ensure valid number, default to 0.0 if NaN
        });
        scaledParamValues.push(...scaledZGEValues.slice(0, textOverlayZGEIndex));
        if (textOverlay) scaledParamValues.push(...TextOverlay.parameterDefaults(textOverlay.options));
        scaledParamValues.push(...scaledZGEValues.slice(textOverlayZGEIndex));
        const encodedHexValues = encodeFloatsToCompressedHex(scaledParamValues);
        templateXMLText = templateXMLText.replace('<![CDATA[789C]]>', `<![CDATA[${encodedHexValues}]]>`);
        // =================================================================

        // 7. Parameter Names for CDATA (ParamHelpConst)
        let paramNamesCDATA = '<![CDATA[';
        if (zgedelta) {paramNamesCDATA += 'Speed\n';}
        
        // Helper function to format ZGE variable names for display (e.g., "zgeMyVar" to "My Var")
        function formatParamNameForDisplay(str) {
            // Remove "ZGE" prefix if present
            const nameWithoutPrefix = str.startsWith('ZGE') ? str.substring(3) : str;
            const words = nameWithoutPrefix.split(/(?=[A-Z])/); // Split by capital letters
            return words.map((word, index) => {
              // Capitalize first word, rest are already capitalized appropriately
              if (index === 0) return word.charAt(0).toUpperCase() + word.slice(1);
              return word;
            }).join(' ');
        }

        const zgeParameterLabels = [];
        ZGEvars.forEach(function(param) {
            let tagsString = "";
            if (param.listItems && param.listItems.length > 0) {
                const listItemsLiteral = param.listItems.map(item => `"${item}"`).join(', ');
                tagsString += ` @${param.listTag || 'list'}: ${listItemsLiteral}`;
            }
            if (param.tags && param.tags.length > 0) {
                tagsString += ' ' + param.tags.map(tag => '@' + tag).join(' ');
            }
            zgeParameterLabels.push(formatParamNameForDisplay(param.id) + tagsString);
        });
        zgeParameterLabels.slice(0, textOverlayZGEIndex).forEach(label => { paramNamesCDATA += label + '\n'; });
        if (textOverlay) {
            TextOverlay.parameterLabels(textOverlay.options).forEach(label => { paramNamesCDATA += label + '\n'; });
        }
        zgeParameterLabels.slice(textOverlayZGEIndex).forEach(label => { paramNamesCDATA += label + '\n'; });
        // Ensure at least one entry if ZGEvars is empty but zgedelta is not, or a default for empty.
        if (ZGEvars.length === 0 && !zgedelta) {
            // If no params and no zgedelta, ZGE might expect a default like "Alpha" or just an empty CDATA
            // The original template had "Alpha", let's keep a placeholder if completely empty.
            // However, the regex for ParamHelpConst might be specific.
            // For now, if it's empty, it will just be "<![CDATA[]]>" which is fine.
            // If ZGEvars is empty and no zgedelta, it will be an empty CDATA.
            // If zgedelta is true and ZGEvars is empty, it will be "<![CDATA[Speed\n]]>".
        }
         paramNamesCDATA += ']]>'; // Close CDATA
        templateXMLText = templateXMLText.replace('<![CDATA[Alpha\n]]>', paramNamesCDATA);


        // Preserve the established parameter editor/encoding, then add visual passes.
        if (visualContainer) templateXMLText = VisualBuffers.inject(templateXMLText, visualContainer, ZGEvars);
        templateXMLText = Tempo.inject(templateXMLText);
        if (typeof MidiInput !== 'undefined') templateXMLText = MidiInput.inject(templateXMLText, pako);
        else if (/ZGEMidi|\bMidiNoteVelocity\s*\(/.test(rawInputCode)) throw new Error('MIDI module is not loaded. Reload the converter.');
        if (effectHelp !== null) templateXMLText = EffectHelp.inject(templateXMLText, effectHelp);

        // Final output assignment
        finalOutputCode = templateXMLText;
        document.getElementById('outputCode').value = finalOutputCode;

    } catch (error) {
        console.error('Processing error:', error);
        document.getElementById('outputCode').value = '';
        const download = document.getElementById('downloadButton');
        if (download) download.setAttribute('href', '#');
        displayNotification(`Error during conversion: ${error.message}. Check console for details.`, 'error');
        return; // Halt conversion process
    }
    
    // Display the "Operation completed!" notification (or it might be overwritten by warnings)
    // It's better if displayNotification is the single source of truth for the notification bar.
    // So, if there were no warnings, show "Operation completed!"
    const notificationElement = document.getElementById('notification');
    if (notificationElement.innerHTML === '' || notificationElement.classList.contains('hidden')) {
         // If no warnings were added, or it was hidden, show completion.
         // However, displayNotification now manages its own timeout.
         // We can add a success message if no warnings.
         let hasWarnings = false;
         notificationElement.querySelectorAll('.notification-message').forEach(msgElement => {
             if (msgElement.classList.contains('notification-warning')) {
                 hasWarnings = true;
             }
         });
         if (!hasWarnings) {
            displayNotification('Operation completed!', 'info');
         }
    } else if (!notificationElement.classList.contains('hidden') && notificationElement.innerHTML !== '') {
        // If there are warnings, append the success message.
        displayNotification('Operation completed!', 'info');
    }


    // Create or update the download link
    let downloadButton = document.getElementById('downloadButton');
    if (!downloadButton) {
        downloadButton = document.createElement('a');
        downloadButton.id = 'downloadButton';
        downloadButton.className = 'button';
        downloadButton.textContent = '⇩ Download ZGE Project';
        document.querySelector('#outputActions').appendChild(downloadButton);
    }
    
    // Set the download link with the converted code
    const dataUri = 'data:text/plain;charset=utf-8,' + encodeURIComponent(finalOutputCode);
    downloadButton.setAttribute('href', dataUri);
    downloadButton.setAttribute('download', title + '.zgeproj');

});
