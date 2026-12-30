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
    const notification = document.getElementById('notification');
    notification.innerHTML = '';
    notification.classList.add('hidden');
    if (notificationTimeout) clearTimeout(notificationTimeout);

    try {
        const channels = {};
        for (let i = 0; i < 4; i++) {
            const row = document.getElementById(`ichannel${i}Row`);
            if (row && row.style.display !== 'none') {
                channels[`iChannel${i}`] = {
                    source: document.getElementById(`ichannel${i}Source`).value,
                    size: parseInt(document.getElementById(`ichannel${i}Size`).value, 10),
                };
            }
        }
        const result = await Shadertoy2ZGE.convert({
            source: inputCodeElement.value,
            template: templateSelect.value.replace('templates/', '').replace('.zgeproj', ''),
            channels,
        });
        document.getElementById('outputCode').value = result.project;
        result.messages.forEach(entry => displayNotification(entry.message, entry.type));
        displayNotification('Operation completed!', 'info');

        let downloadButton = document.getElementById('downloadButton');
        if (!downloadButton) {
            downloadButton = document.createElement('a');
            downloadButton.id = 'downloadButton';
            downloadButton.className = 'button';
            downloadButton.textContent = '⇩ Download ZGE Project';
            document.querySelector('#outputActions').appendChild(downloadButton);
        }
        downloadButton.setAttribute('href', 'data:text/plain;charset=utf-8,' + encodeURIComponent(result.project));
        downloadButton.setAttribute('download', result.filename);
    } catch (error) {
        console.error('Processing error:', error);
        document.getElementById('outputCode').value = '';
        const download = document.getElementById('downloadButton');
        if (download) download.setAttribute('href', '#');
        displayNotification(`Error during conversion: ${error.message}. Check console for details.`, 'error');
    }
});
