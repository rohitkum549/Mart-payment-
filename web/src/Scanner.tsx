import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, ScanLine, X } from 'lucide-react';

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      className="modal"
      ref={dialog}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <div>
        <div className="between">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

type ScannerProps = {
  title: string;
  onCode: (code: string, equivalentEan?: string, format?: string) => void;
  onClose: () => void;
  manual?: boolean;
  product?: boolean;
  cameraOnly?: boolean;
  children?: ReactNode;
};

export default function Scanner({
  title,
  onCode,
  onClose,
  manual,
  product,
  cameraOnly,
  children,
}: ScannerProps) {
  const [camera, setCamera] = useState(!manual);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const callback = useRef(onCode);
  callback.current = onCode;

  useEffect(() => {
    if (!camera) return;
    let closed = false;
    let stream: MediaStream | undefined;
    let timer: number;
    const player = video.current!;
    const stop = () => {
      closed = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      player.srcObject = null;
    };
    async function start() {
      try {
        const { BrowserMultiFormatReader, BarcodeFormat } = await import('@zxing/browser');
        if (closed) return;
        const reader = new BrowserMultiFormatReader();
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        });
        if (closed) return stop();
        player.srcObject = stream;
        await player.play();
        if (closed) return;
        timer = window.setInterval(() => {
          if (closed || player.readyState < 2) return;
          let result;
          try {
            result = reader.decode(player);
          } catch {
            return;
          } // Most frames contain no complete code.
          stop();
          // ZXing can report an EAN-13 starting with zero as the equivalent UPC-A.
          const code = result.getText();
          callback.current(
            code,
            result.getBarcodeFormat() === BarcodeFormat.UPC_A ? '0' + code : undefined,
            BarcodeFormat[result.getBarcodeFormat()],
          );
        }, 240);
      } catch {
        if (!closed) {
          stop();
          setError(
            cameraOnly
              ? 'Camera unavailable. Use HTTPS and allow camera access, then retry.'
              : 'Camera unavailable. Use HTTPS and allow camera access, or enter the code below.',
          );
          setCamera(false);
        }
      }
    }
    void start();
    return stop;
  }, [camera]);
  return (
    <Modal title={title} onClose={onClose}>
      {camera && (
        <>
          <div className="camera">
            <video muted playsInline ref={video} />
            <ScanLine />
          </div>
          <p>Hold the {product ? 'barcode or QR' : 'QR code'} steady inside the frame.</p>
        </>
      )}
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {!cameraOnly && (
        <form
          className="codeForm"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onCode(text.trim());
          }}
        >
          <label htmlFor="scanCode">{product ? 'Barcode number' : 'Enter code'}</label>
          <div className="row">
            <input
              id="scanCode"
              required
              value={text}
              inputMode="text"
              autoFocus={manual}
              placeholder={product ? 'Barcode or QR text' : 'Type or paste code'}
              onChange={(e) => setText(e.target.value)}
            />
            <button className="primary" disabled={!text.trim()}>
              {product ? 'Add item' : 'Continue'}
            </button>
          </div>
        </form>
      )}
      {!camera && (
        <button
          className="subtle"
          onClick={() => {
            setError('');
            setCamera(true);
          }}
        >
          <Camera size={18} />
          Use camera
        </button>
      )}
      {children}
    </Modal>
  );
}
