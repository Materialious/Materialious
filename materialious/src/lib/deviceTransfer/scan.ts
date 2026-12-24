import { Camera } from '@capacitor/camera';
import { parseTransferInput } from './code';

// Photos are far larger than needed. A second, smaller size helps with noisy ones.
const sizes = [1600, 800];

async function loadImage(source: string): Promise<HTMLImageElement> {
	const image = new Image();
	image.src = source;
	await image.decode();
	return image;
}

async function readQrCode(source: string): Promise<string | null> {
	const [{ default: jsQR }, image] = await Promise.all([import('jsqr'), loadImage(source)]);
	const canvas = document.createElement('canvas');
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (!context) return null;

	for (const size of sizes) {
		const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
		canvas.width = Math.round(image.naturalWidth * scale);
		canvas.height = Math.round(image.naturalHeight * scale);
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
		const result = jsQR(data, width, height);
		if (result) return result.data;
	}
	return null;
}

export type ScanResult = { code: string } | 'cancelled' | 'notFound';

/** Take a photo of the other device's QR code. The camera app needs no permission from us. */
export async function scanTransferCode(): Promise<ScanResult> {
	let source: string | undefined;
	try {
		source = (await Camera.takePhoto({ quality: 90, webUseInput: true })).webPath;
	} catch (error) {
		if (/cancel/i.test(String(error))) return 'cancelled';
		throw error;
	}
	if (!source) return 'notFound';

	try {
		const text = await readQrCode(source);
		const code = text && parseTransferInput(text);
		return code ? { code } : 'notFound';
	} finally {
		if (source.startsWith('blob:')) URL.revokeObjectURL(source);
	}
}
