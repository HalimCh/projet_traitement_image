#importation de biblios
from flask import Flask, render_template, request, jsonify, send_file, session
from werkzeug.utils import secure_filename
import os
import uuid
import cv2
import numpy as np
from PIL import Image
import io
import base64
from datetime import timedelta
#this is the main file
app = Flask(__name__)
app.secret_key = 'your-secret-key-change-in-production'
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB max file size
app.config['UPLOAD_FOLDER'] = 'uploads'
app.config['PERMANENT_SESSION_LIFETIME'] = timedelta(hours=2)

ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'bmp', 'webp', 'tiff'}

# Ensure upload folder exists
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

def image_to_base64(img_array):
    """Convert numpy array to base64 string"""
    if len(img_array.shape) == 2:
        img = Image.fromarray(img_array)
    else:
        img = Image.fromarray(cv2.cvtColor(img_array, cv2.COLOR_BGR2RGB))
    
    buffer = io.BytesIO()
    img.save(buffer, format='PNG')
    buffer.seek(0)
    return base64.b64encode(buffer.getvalue()).decode()

def base64_to_image(base64_string):
    """Convert base64 string to numpy array"""
    img_data = base64.b64decode(base64_string.split(',')[1] if ',' in base64_string else base64_string)
    img = Image.open(io.BytesIO(img_data))
    return cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)

class ImageProcessor:
    @staticmethod
    def convert_to_grayscale(img):
        """Convert image to grayscale"""
        if len(img.shape) == 3:
            return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        return img
    
    @staticmethod
    def apply_threshold(img, threshold_value=127, threshold_type='binary'):
        """Apply thresholding"""
        gray = ImageProcessor.convert_to_grayscale(img)
        
        if threshold_type == 'binary':
            _, result = cv2.threshold(gray, threshold_value, 255, cv2.THRESH_BINARY)
        elif threshold_type == 'binary_inv':
            _, result = cv2.threshold(gray, threshold_value, 255, cv2.THRESH_BINARY_INV)
        elif threshold_type == 'adaptive_mean':
            result = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, 
                                          cv2.THRESH_BINARY, 11, 2)
        elif threshold_type == 'adaptive_gaussian':
            result = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, 
                                          cv2.THRESH_BINARY, 11, 2)
        elif threshold_type == 'otsu':
            _, result = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        else:
            result = gray
        
        return result
    
    @staticmethod
    def apply_blur(img, blur_type='gaussian', kernel_size=5):
        """Apply blur filter"""
        if kernel_size % 2 == 0:
            kernel_size += 1
        
        if blur_type == 'gaussian':
            return cv2.GaussianBlur(img, (kernel_size, kernel_size), 0)
        elif blur_type == 'median':
            return cv2.medianBlur(img, kernel_size)
        elif blur_type == 'bilateral':
            return cv2.bilateralFilter(img, kernel_size, 75, 75)
        elif blur_type == 'average':
            return cv2.blur(img, (kernel_size, kernel_size))
        return img
    
    @staticmethod
    def adjust_brightness_contrast(img, brightness=0, contrast=0):
        """Adjust brightness and contrast"""
        img = img.astype(np.float32)
        
        # Brightness
        img = img + brightness
        
        # Contrast
        factor = (259 * (contrast + 255)) / (255 * (259 - contrast))
        img = factor * (img - 128) + 128
        
        img = np.clip(img, 0, 255)
        return img.astype(np.uint8)
    
    @staticmethod
    def resize_image(img, width=None, height=None, scale_percent=None):
        """Resize image"""
        if scale_percent:
            width = int(img.shape[1] * scale_percent / 100)
            height = int(img.shape[0] * scale_percent / 100)
        elif width and not height:
            ratio = width / img.shape[1]
            height = int(img.shape[0] * ratio)
        elif height and not width:
            ratio = height / img.shape[0]
            width = int(img.shape[1] * ratio)
        
        return cv2.resize(img, (width, height), interpolation=cv2.INTER_LANCZOS4)
    
    @staticmethod
    def rotate_image(img, angle):
        """Rotate image"""
        (h, w) = img.shape[:2]
        center = (w // 2, h // 2)
        M = cv2.getRotationMatrix2D(center, angle, 1.0)
        
        cos = np.abs(M[0, 0])
        sin = np.abs(M[0, 1])
        new_w = int((h * sin) + (w * cos))
        new_h = int((h * cos) + (w * sin))
        
        M[0, 2] += (new_w / 2) - center[0]
        M[1, 2] += (new_h / 2) - center[1]
        
        return cv2.warpAffine(img, M, (new_w, new_h), 
                             borderMode=cv2.BORDER_CONSTANT, 
                             borderValue=(0, 0, 0))
    
    @staticmethod
    def flip_image(img, direction='horizontal'):
        """Flip image"""
        if direction == 'horizontal':
            return cv2.flip(img, 1)
        elif direction == 'vertical':
            return cv2.flip(img, 0)
        elif direction == 'both':
            return cv2.flip(img, -1)
        return img
    
    @staticmethod
    def equalize_histogram(img):
        """Equalize histogram"""
        if len(img.shape) == 3:
            # Convert to YCrCb and equalize Y channel
            ycrcb = cv2.cvtColor(img, cv2.COLOR_BGR2YCrCb)
            ycrcb[:, :, 0] = cv2.equalizeHist(ycrcb[:, :, 0])
            return cv2.cvtColor(ycrcb, cv2.COLOR_YCrCb2BGR)
        else:
            return cv2.equalizeHist(img)
    
    @staticmethod
    def normalize_image(img):
        """Normalize image to 0-255 range"""
        return cv2.normalize(img, None, 0, 255, cv2.NORM_MINMAX)
    
    @staticmethod
    def extract_channel(img, channel='red'):
        """Extract specific color channel"""
        if len(img.shape) == 2:
            return img
        
        b, g, r = cv2.split(img)
        zeros = np.zeros_like(b)
        
        if channel == 'red':
            return cv2.merge([zeros, zeros, r])
        elif channel == 'green':
            return cv2.merge([zeros, g, zeros])
        elif channel == 'blue':
            return cv2.merge([b, zeros, zeros])
        return img
    
    @staticmethod
    def detect_edges(img, method='canny', threshold1=100, threshold2=200):
        """Detect edges"""
        gray = ImageProcessor.convert_to_grayscale(img)
        
        if method == 'canny':
            edges = cv2.Canny(gray, threshold1, threshold2)
        elif method == 'sobel':
            sobelx = cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=5)
            sobely = cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=5)
            edges = np.sqrt(sobelx**2 + sobely**2)
            edges = np.uint8(edges / edges.max() * 255)
        elif method == 'laplacian':
            edges = cv2.Laplacian(gray, cv2.CV_64F)
            edges = np.uint8(np.absolute(edges))
        else:
            edges = gray
        
        return edges
    
    @staticmethod
    def detect_faces(img):
        """Detect faces using Haar Cascade"""
        gray = ImageProcessor.convert_to_grayscale(img)
        face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
        faces = face_cascade.detectMultiScale(gray, 1.1, 4)
        
        result = img.copy()
        for (x, y, w, h) in faces:
            cv2.rectangle(result, (x, y), (x+w, y+h), (0, 255, 0), 2)
        
        return result, len(faces)
    
    @staticmethod
    def calculate_histogram(img):
        """Calculate histogram data"""
        if len(img.shape) == 2:
            hist_gray = cv2.calcHist([img], [0], None, [256], [0, 256])
            return {
                'gray': hist_gray.flatten().tolist(),
                'r': [],
                'g': [],
                'b': []
            }
        else:
            b, g, r = cv2.split(img)
            hist_r = cv2.calcHist([r], [0], None, [256], [0, 256])
            hist_g = cv2.calcHist([g], [0], None, [256], [0, 256])
            hist_b = cv2.calcHist([b], [0], None, [256], [0, 256])
            
            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            hist_gray = cv2.calcHist([gray], [0], None, [256], [0, 256])
            
            return {
                'r': hist_r.flatten().tolist(),
                'g': hist_g.flatten().tolist(),
                'b': hist_b.flatten().tolist(),
                'gray': hist_gray.flatten().tolist()
            }

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/upload', methods=['POST'])
def upload_image():
    """Upload and store image"""
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    
    file = request.files['file']
    
    if file.filename == '':
        return jsonify({'error': 'No file selected'}), 400
    
    if not allowed_file(file.filename):
        return jsonify({'error': 'Invalid file type. Allowed: PNG, JPG, JPEG, BMP, WEBP, TIFF'}), 400
    
    try:
        # Generate unique ID for image
        image_id = str(uuid.uuid4())
        filename = secure_filename(file.filename)
        
        # Read image
        file_bytes = np.frombuffer(file.read(), np.uint8)
        img = cv2.imdecode(file_bytes, cv2.IMREAD_COLOR)
        
        if img is None:
            return jsonify({'error': 'Invalid image file'}), 400
        
        # Save original
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], f"{image_id}.png")
        cv2.imwrite(filepath, img)
        
        # Initialize session storage
        if 'images' not in session:
            session['images'] = {}
        
        session['images'][image_id] = {
            'filename': filename,
            'filepath': filepath,
            'width': img.shape[1],
            'height': img.shape[0]
        }
        session.modified = True
        
        # Generate thumbnail
        thumbnail = cv2.resize(img, (100, 100), interpolation=cv2.INTER_AREA)
        thumbnail_b64 = image_to_base64(thumbnail)
        
        # Calculate histogram
        histogram = ImageProcessor.calculate_histogram(img)
        
        return jsonify({
            'id': image_id,
            'filename': filename,
            'thumbnail': f"data:image/png;base64,{thumbnail_b64}",
            'width': img.shape[1],
            'height': img.shape[0],
            'histogram': histogram
        })
    
    except Exception as e:
        return jsonify({'error': f'Error processing image: {str(e)}'}), 500

@app.route('/process', methods=['POST'])
def process_image():
    """Process image with given parameters"""
    try:
        data = request.json
        image_id = data.get('imageId')
        params = data.get('params', {})
        
        if not image_id or 'images' not in session or image_id not in session['images']:
            return jsonify({'error': 'Image not found'}), 404
        
        # Load original image
        filepath = session['images'][image_id]['filepath']
        img = cv2.imread(filepath)
        
        if img is None:
            return jsonify({'error': 'Error loading image'}), 500
        
        # Apply operations in order
        result = img.copy()
        
        # Grayscale
        if params.get('grayscale', False):
            result = ImageProcessor.convert_to_grayscale(result)
            result = cv2.cvtColor(result, cv2.COLOR_GRAY2BGR)
        
        # Channel extraction
        if params.get('channel') and params['channel'] != 'all':
            result = ImageProcessor.extract_channel(result, params['channel'])
        
        # Brightness and Contrast
        brightness = params.get('brightness', 0)
        contrast = params.get('contrast', 0)
        if brightness != 0 or contrast != 0:
            result = ImageProcessor.adjust_brightness_contrast(result, brightness, contrast)
        
        # Blur
        if params.get('blur', 0) > 0:
            blur_type = params.get('blurType', 'gaussian')
            kernel_size = params.get('blur', 5)
            result = ImageProcessor.apply_blur(result, blur_type, kernel_size)
        
        # Threshold
        if params.get('thresholdEnabled', False):
            threshold_value = params.get('threshold', 127)
            threshold_type = params.get('thresholdType', 'binary')
            result = ImageProcessor.apply_threshold(result, threshold_value, threshold_type)
            result = cv2.cvtColor(result, cv2.COLOR_GRAY2BGR)
        
        # Edge detection
        if params.get('edgeDetection', False):
            edge_method = params.get('edgeMethod', 'canny')
            result = ImageProcessor.detect_edges(result, edge_method)
            result = cv2.cvtColor(result, cv2.COLOR_GRAY2BGR)
        
        # Normalize
        if params.get('normalize', False):
            result = ImageProcessor.normalize_image(result)
        
        # Equalize histogram
        if params.get('equalizeHistogram', False):
            result = ImageProcessor.equalize_histogram(result)
        
        # Rotation
        if params.get('rotation', 0) != 0:
            result = ImageProcessor.rotate_image(result, params['rotation'])
        
        # Scale
        if params.get('scale', 100) != 100:
            result = ImageProcessor.resize_image(result, scale_percent=params['scale'])
        
        # Flip
        if params.get('flipH', False):
            result = ImageProcessor.flip_image(result, 'horizontal')
        if params.get('flipV', False):
            result = ImageProcessor.flip_image(result, 'vertical')
        
        # Face detection
        faces_count = 0
        if params.get('detectFaces', False):
            result, faces_count = ImageProcessor.detect_faces(result)
        
        # Convert to base64
        result_b64 = image_to_base64(result)
        
        # Calculate histogram
        histogram = ImageProcessor.calculate_histogram(result)
        
        return jsonify({
            'processed': f"data:image/png;base64,{result_b64}",
            'histogram': histogram,
            'facesDetected': faces_count
        })
    
    except Exception as e:
        return jsonify({'error': f'Error processing image: {str(e)}'}), 500

@app.route('/download/<image_id>', methods=['POST'])
def download_image(image_id):
    """Download processed image"""
    try:
        data = request.json
        image_data = data.get('imageData')
        
        if not image_data:
            return jsonify({'error': 'No image data provided'}), 400
        
        # Convert base64 to image
        img = base64_to_image(image_data)
        
        # Save to buffer
        buffer = io.BytesIO()
        pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        pil_img.save(buffer, format='PNG')
        buffer.seek(0)
        
        filename = session['images'][image_id]['filename'] if image_id in session.get('images', {}) else 'processed_image.png'
        base_name = os.path.splitext(filename)[0]
        
        return send_file(
            buffer,
            mimetype='image/png',
            as_attachment=True,
            download_name=f"{base_name}_processed.png"
        )
    
    except Exception as e:
        return jsonify({'error': f'Error downloading image: {str(e)}'}), 500

@app.route('/delete/<image_id>', methods=['DELETE'])
def delete_image(image_id):
    """Delete image from session"""
    try:
        if 'images' in session and image_id in session['images']:
            filepath = session['images'][image_id]['filepath']
            if os.path.exists(filepath):
                os.remove(filepath)
            del session['images'][image_id]
            session.modified = True
            return jsonify({'success': True})
        return jsonify({'error': 'Image not found'}), 404
    except Exception as e:
        return jsonify({'error': f'Error deleting image: {str(e)}'}), 500

@app.errorhandler(413)
def too_large(e):
    return jsonify({'error': 'File is too large. Maximum size is 16MB'}), 413

@app.errorhandler(500)
def internal_error(e):
    return jsonify({'error': 'Internal server error'}), 500

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)