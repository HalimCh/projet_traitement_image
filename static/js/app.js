// Application State
const state = {
    images: {},
    activeImageId: null,
    params: getDefaultParams(),
    history: [getDefaultParams()],
    historyIndex: 0,
    showComparison: true,
    histogramMode: 'rgb',
    comparisonPosition: 50,
    isDragging: false
};

function getDefaultParams() {
    return {
        grayscale: false,
        brightness: 0,
        contrast: 0,
        blur: 0,
        blurType: 'gaussian',
        thresholdEnabled: false,
        threshold: 127,
        thresholdType: 'binary',
        edgeDetection: false,
        edgeMethod: 'canny',
        rotation: 0,
        scale: 100,
        flipH: false,
        flipV: false,
        normalize: false,
        equalizeHistogram: false,
        detectFaces: false,
        channel: 'all'
    };
}

// Toast Notifications
function showToast(title, message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
        <div class="toast-title">${title}</div>
        <div class="toast-message">${message}</div>
    `;
    container.appendChild(toast);
    
    setTimeout(() => {
        toast.style.animation = 'slideIn 0.3s ease-out reverse';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// File Upload
const uploadArea = document.getElementById('uploadArea');
const fileInput = document.getElementById('fileInput');

uploadArea.addEventListener('click', () => fileInput.click());

uploadArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadArea.classList.add('dragover');
});

uploadArea.addEventListener('dragleave', () => {
    uploadArea.classList.remove('dragover');
});

uploadArea.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.classList.remove('dragover');
    
    const file = e.dataTransfer.files[0];
    if (file) uploadImage(file);
});

fileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) uploadImage(file);
});

async function uploadImage(file) {
    if (!file.type.startsWith('image/')) {
        showToast('Erreur', 'Le fichier doit être une image', 'error');
        return;
    }
    
    if (file.size > 16 * 1024 * 1024) {
        showToast('Erreur', 'La taille maximale est de 16 MB', 'error');
        return;
    }
    
    showLoading(true);
    
    const formData = new FormData();
    formData.append('file', file);
    
    try {
        const response = await fetch('/upload', {
            method: 'POST',
            body: formData
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'Upload failed');
        }
        
        state.images[data.id] = {
            id: data.id,
            filename: data.filename,
            thumbnail: data.thumbnail,
            width: data.width,
            height: data.height,
            originalHistogram: data.histogram
        };
        
        state.activeImageId = data.id;
        state.params = getDefaultParams();
        state.history = [getDefaultParams()];
        state.historyIndex = 0;
        
        updateGallery();
        await processCurrentImage();
        showImageDisplay();
        updateImageInfo();
        
        showToast('Succès', `Image chargée: ${data.filename}`, 'success');
    } catch (error) {
        showToast('Erreur', error.message, 'error');
    } finally {
        showLoading(false);
    }
}

// Process Image
async function processCurrentImage() {
    if (!state.activeImageId) return;
    
    showLoading(true);
    
    try {
        const response = await fetch('/process', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                imageId: state.activeImageId,
                params: state.params
            })
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'Processing failed');
        }
        
        displayImages(data.processed);
        updateHistogram(data.histogram);
        
        if (data.facesDetected !== undefined && state.params.detectFaces) {
            const info = document.getElementById('facesInfo');
            info.style.display = 'block';
            info.textContent = `${data.facesDetected} visage(s) détecté(s)`;
        } else {
            document.getElementById('facesInfo').style.display = 'none';
        }
        
    } catch (error) {
        showToast('Erreur', error.message, 'error');
    } finally {
        showLoading(false);
    }
}

// Display Images
function displayImages(processedSrc) {
    const originalImg = state.images[state.activeImageId];
    if (!originalImg) return;
    
    const originalCanvas = document.getElementById('originalCanvas');
    const processedCanvas = document.getElementById('processedCanvas');
    const container = document.getElementById('imageContainer');
    
    // Load original
    const origImg = new Image();
    origImg.onload = () => {
        const ctx = originalCanvas.getContext('2d');
        originalCanvas.width = origImg.width;
        originalCanvas.height = origImg.height;
        ctx.drawImage(origImg, 0, 0);
        fitCanvasToContainer(container);
    };
    origImg.src = originalImg.thumbnail.includes('base64') ? 
        originalImg.thumbnail : 
        `/uploads/${state.activeImageId}.png`;
    
    // Load processed
    const procImg = new Image();
    procImg.onload = () => {
        const ctx = processedCanvas.getContext('2d');
        processedCanvas.width = procImg.width;
        processedCanvas.height = procImg.height;
        ctx.drawImage(procImg, 0, 0);
        fitCanvasToContainer(container);
        updateComparisonView();
    };
    procImg.src = processedSrc;
    
    state.images[state.activeImageId].processedSrc = processedSrc;
}

function fitCanvasToContainer(container) {
    const canvases = container.querySelectorAll('canvas');
    const containerRect = container.getBoundingClientRect();
    const maxWidth = containerRect.width - 100;
    const maxHeight = containerRect.height - 100;
    
    canvases.forEach(canvas => {
        const imgRatio = canvas.width / canvas.height;
        const containerRatio = maxWidth / maxHeight;
        
        if (imgRatio > containerRatio) {
            canvas.style.width = `${maxWidth}px`;
            canvas.style.height = `${maxWidth / imgRatio}px`;
        } else {
            canvas.style.height = `${maxHeight}px`;
            canvas.style.width = `${maxHeight * imgRatio}px`;
        }
    });
}

function updateComparisonView() {
    const processedCanvas = document.getElementById('processedCanvas');
    const slider = document.getElementById('comparisonSlider');
    
    if (state.showComparison) {
        processedCanvas.style.clipPath = `inset(0 ${100 - state.comparisonPosition}% 0 0)`;
        slider.style.left = `${state.comparisonPosition}%`;
        slider.style.display = 'block';
    } else {
        processedCanvas.style.clipPath = 'none';
        slider.style.display = 'none';
    }
}

// Comparison Slider
const comparisonSlider = document.getElementById('comparisonSlider');
const imageContainer = document.getElementById('imageContainer');

comparisonSlider.addEventListener('mousedown', () => {
    state.isDragging = true;
});

document.addEventListener('mousemove', (e) => {
    if (!state.isDragging || !state.showComparison) return;
    
    const rect = imageContainer.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
    
    state.comparisonPosition = percentage;
    updateComparisonView();
});

document.addEventListener('mouseup', () => {
    state.isDragging = false;
});

// Gallery
function updateGallery() {
    const gallery = document.getElementById('gallery');
    gallery.innerHTML = '';
    
    const imageIds = Object.keys(state.images);
    if (imageIds.length === 0) {
        gallery.style.display = 'none';
        return;
    }
    
    gallery.style.display = 'flex';
    
    imageIds.forEach(id => {
        const img = state.images[id];
        const item = document.createElement('div');
        item.className = `gallery-item ${id === state.activeImageId ? 'active' : ''}`;
        item.innerHTML = `
            <img src="${img.thumbnail}" alt="${img.filename}">
            <button class="gallery-item-delete">✕</button>
            <div class="gallery-item-name">${img.filename}</div>
        `;
        
        item.querySelector('img').addEventListener('click', () => selectImage(id));
        item.querySelector('.gallery-item-delete').addEventListener('click', (e) => {
            e.stopPropagation();
            deleteImage(id);
        });
        
        gallery.appendChild(item);
    });
}

async function selectImage(id) {
    state.activeImageId = id;
    state.params = getDefaultParams();
    state.history = [getDefaultParams()];
    state.historyIndex = 0;
    
    updateAllControls();
    updateGallery();
    updateImageInfo();
    await processCurrentImage();
}

async function deleteImage(id) {
    try {
        const response = await fetch(`/delete/${id}`, { method: 'DELETE' });
        
        if (!response.ok) {
            throw new Error('Delete failed');
        }
        
        delete state.images[id];
        
        const imageIds = Object.keys(state.images);
        if (id === state.activeImageId) {
            if (imageIds.length > 0) {
                await selectImage(imageIds[0]);
            } else {
                state.activeImageId = null;
                hideImageDisplay();
            }
        }
        
        updateGallery();
        showToast('Succès', 'Image supprimée', 'success');
    } catch (error) {
        showToast('Erreur', 'Impossible de supprimer l\'image', 'error');
    }
}

// Histogram
function updateHistogram(histData) {
    const canvas = document.getElementById('histogramCanvas');
    const ctx = canvas.getContext('2d');
    const width = canvas.width = canvas.offsetWidth;
    const height = canvas.height = 180;
    
    ctx.clearRect(0, 0, width, height);
    
    if (state.histogramMode === 'rgb') {
        drawHistogramChannel(ctx, histData.r, width, height, 'rgba(255, 0, 0, 0.7)');
        drawHistogramChannel(ctx, histData.g, width, height, 'rgba(0, 255, 0, 0.7)');
        drawHistogramChannel(ctx, histData.b, width, height, 'rgba(0, 0, 255, 0.7)');
    } else {
        drawHistogramChannel(ctx, histData.gray, width, height, 'rgba(200, 200, 200, 0.9)');
    }
}

function drawHistogramChannel(ctx, data, width, height, color) {
    if (!data || data.length === 0) return;
    
    const max = Math.max(...data);
    if (max === 0) return;
    
    const barWidth = width / 256;
    
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = color;
    
    for (let i = 0; i < 256; i++) {
        const barHeight = (data[i] / max) * height * 0.9;
        const x = i * barWidth;
        const y = height - barHeight;
        
        ctx.fillRect(x, y, barWidth, barHeight);
    }
    
    ctx.globalCompositeOperation = 'source-over';
}

// Histogram Mode Buttons
document.querySelectorAll('.histogram-controls .btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.histogram-controls .btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.histogramMode = btn.dataset.mode;
        
        if (state.activeImageId && state.images[state.activeImageId].processedSrc) {
            // Trigger a reprocess to get updated histogram
            processCurrentImage();
        }
    });
});

// Controls
function setupControls() {
    // Grayscale
    document.getElementById('grayscaleCheck').addEventListener('change', (e) => {
        updateParam('grayscale', e.target.checked);
    });
    
    // Sliders
    setupSlider('brightness', 'brightnessSlider', 'brightnessValue');
    setupSlider('contrast', 'contrastSlider', 'contrastValue');
    setupSlider('blur', 'blurSlider', 'blurValue');
    setupSlider('threshold', 'thresholdSlider', 'thresholdValue');
    setupSlider('rotation', 'rotationSlider', 'rotationValue');
    setupSlider('scale', 'scaleSlider', 'scaleValue');
    
    // Blur type
    document.getElementById('blurType').addEventListener('change', (e) => {
        updateParam('blurType', e.target.value);
    });
    
    // Threshold
    document.getElementById('thresholdCheck').addEventListener('change', (e) => {
        updateParam('thresholdEnabled', e.target.checked);
        document.getElementById('thresholdControls').style.display = e.target.checked ? 'block' : 'none';
    });
    
    document.getElementById('thresholdType').addEventListener('change', (e) => {
        updateParam('thresholdType', e.target.value);
    });
    
    // Edge detection
    document.getElementById('edgeDetectionCheck').addEventListener('change', (e) => {
        updateParam('edgeDetection', e.target.checked);
        document.getElementById('edgeControls').style.display = e.target.checked ? 'block' : 'none';
    });
    
    document.getElementById('edgeMethod').addEventListener('change', (e) => {
        updateParam('edgeMethod', e.target.value);
    });
    
    // Flip buttons
    document.getElementById('flipHBtn').addEventListener('click', () => {
        const newValue = !state.params.flipH;
        updateParam('flipH', newValue);
        document.getElementById('flipHBtn').classList.toggle('btn-primary', newValue);
    });
    
    document.getElementById('flipVBtn').addEventListener('click', () => {
        const newValue = !state.params.flipV;
        updateParam('flipV', newValue);
        document.getElementById('flipVBtn').classList.toggle('btn-primary', newValue);
    });
    
    // Advanced
    document.getElementById('normalizeCheck').addEventListener('change', (e) => {
        updateParam('normalize', e.target.checked);
    });
    
    document.getElementById('equalizeCheck').addEventListener('change', (e) => {
        updateParam('equalizeHistogram', e.target.checked);
    });
    
    document.getElementById('detectFacesCheck').addEventListener('change', (e) => {
        updateParam('detectFaces', e.target.checked);
    });
    
    // Channel
    document.getElementById('channelSelect').addEventListener('change', (e) => {
        updateParam('channel', e.target.value);
    });
}

function setupSlider(param, sliderId, valueId) {
    const slider = document.getElementById(sliderId);
    const valueLabel = document.getElementById(valueId);
    
    slider.addEventListener('input', (e) => {
        const value = parseInt(e.target.value);
        valueLabel.textContent = value;
        updateParam(param, value);
    });
}

function updateParam(key, value) {
    state.params[key] = value;
    addToHistory();
    processCurrentImage();
    updateButtons();
}

function addToHistory() {
    state.history = state.history.slice(0, state.historyIndex + 1);
    state.history.push({ ...state.params });
    state.historyIndex++;
}

function updateAllControls() {
    document.getElementById('grayscaleCheck').checked = state.params.grayscale;
    document.getElementById('brightnessSlider').value = state.params.brightness;
    document.getElementById('brightnessValue').textContent = state.params.brightness;
    document.getElementById('contrastSlider').value = state.params.contrast;
    document.getElementById('contrastValue').textContent = state.params.contrast;
    document.getElementById('blurSlider').value = state.params.blur;
    document.getElementById('blurValue').textContent = state.params.blur;
    document.getElementById('blurType').value = state.params.blurType;
    document.getElementById('thresholdCheck').checked = state.params.thresholdEnabled;
    document.getElementById('thresholdSlider').value = state.params.threshold;
    document.getElementById('thresholdValue').textContent = state.params.threshold;
    document.getElementById('thresholdType').value = state.params.thresholdType;
    document.getElementById('thresholdControls').style.display = state.params.thresholdEnabled ? 'block' : 'none';
    document.getElementById('edgeDetectionCheck').checked = state.params.edgeDetection;
    document.getElementById('edgeMethod').value = state.params.edgeMethod;
    document.getElementById('edgeControls').style.display = state.params.edgeDetection ? 'block' : 'none';
    document.getElementById('rotationSlider').value = state.params.rotation;
    document.getElementById('rotationValue').textContent = state.params.rotation;
    document.getElementById('scaleSlider').value = state.params.scale;
    document.getElementById('scaleValue').textContent = state.params.scale;
    document.getElementById('flipHBtn').classList.toggle('btn-primary', state.params.flipH);
    document.getElementById('flipVBtn').classList.toggle('btn-primary', state.params.flipV);
    document.getElementById('normalizeCheck').checked = state.params.normalize;
    document.getElementById('equalizeCheck').checked = state.params.equalizeHistogram;
    document.getElementById('detectFacesCheck').checked = state.params.detectFaces;
    document.getElementById('channelSelect').value = state.params.channel;
}

// Header Buttons
document.getElementById('undoBtn').addEventListener('click', undo);
document.getElementById('redoBtn').addEventListener('click', redo);
document.getElementById('compareBtn').addEventListener('click', toggleComparison);
document.getElementById('downloadBtn').addEventListener('click', downloadImage);
document.getElementById('resetBtn').addEventListener('click', resetParams);

function undo() {
    if (state.historyIndex > 0) {
        state.historyIndex--;
        state.params = { ...state.history[state.historyIndex] };
        updateAllControls();
        processCurrentImage();
        updateButtons();
    }
}

function redo() {
    if (state.historyIndex < state.history.length - 1) {
        state.historyIndex++;
        state.params = { ...state.history[state.historyIndex] };
        updateAllControls();
        processCurrentImage();
        updateButtons();
    }
}

function toggleComparison() {
    state.showComparison = !state.showComparison;
    updateComparisonView();
    document.getElementById('compareBtn').classList.toggle('btn-primary', state.showComparison);
}

async function downloadImage() {
    if (!state.activeImageId || !state.images[state.activeImageId].processedSrc) return;
    
    try {
        const response = await fetch(`/download/${state.activeImageId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                imageData: state.images[state.activeImageId].processedSrc
            })
        });
        
        if (!response.ok) throw new Error('Download failed');
        
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = state.images[state.activeImageId].filename.replace(/\.[^/.]+$/, '_processed.png');
        a.click();
        URL.revokeObjectURL(url);
        
        showToast('Succès', 'Image téléchargée', 'success');
    } catch (error) {
        showToast('Erreur', 'Impossible de télécharger l\'image', 'error');
    }
}

function resetParams() {
    state.params = getDefaultParams();
    state.history = [getDefaultParams()];
    state.historyIndex = 0;
    updateAllControls();
    processCurrentImage();
    updateButtons();
    showToast('Info', 'Paramètres réinitialisés', 'info');
}

function updateButtons() {
    document.getElementById('undoBtn').disabled = state.historyIndex <= 0;
    document.getElementById('redoBtn').disabled = state.historyIndex >= state.history.length - 1;
    document.getElementById('compareBtn').disabled = !state.activeImageId;
    document.getElementById('downloadBtn').disabled = !state.activeImageId;
}

// UI Helpers
function showImageDisplay() {
    document.getElementById('uploadArea').style.display = 'none';
    document.getElementById('imageDisplay').style.display = 'flex';
}

function hideImageDisplay() {
    document.getElementById('uploadArea').style.display = 'flex';
    document.getElementById('imageDisplay').style.display = 'none';
}

function showLoading(show) {
    document.getElementById('loadingOverlay').style.display = show ? 'flex' : 'none';
}

function updateImageInfo() {
    if (!state.activeImageId) return;
    
    const img = state.images[state.activeImageId];
    document.getElementById('imageInfoContent').innerHTML = `
        <div style="margin-bottom: 0.5rem;"><strong>Nom:</strong> ${img.filename}</div>
        <div style="margin-bottom: 0.5rem;"><strong>Dimensions:</strong> ${img.width}×${img.height}px</div>
        <div><strong>Ratio:</strong> ${(img.width / img.height).toFixed(2)}</div>
    `;
}

// Keyboard Shortcuts
document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        undo();
    } else if (e.ctrlKey && e.key === 'y') {
        e.preventDefault();
        redo();
    }
});

// Initialize
setupControls();
updateButtons();