import { useState } from 'react';
import { useT } from '../i18n/useT';

interface Props {
  src: string;
  alt: string;
}

/**
 * Remote images are explicit network actions. Keep this shared by Markdown
 * and structured MCP Apps so the renderer CSP can allow remote images without
 * creating an unconsented image-fetch path in either surface.
 */
export default function RemoteImageWithConsent({ src, alt }: Props) {
  const t = useT();
  const [requested, setRequested] = useState(false);
  const [failed, setFailed] = useState(false);
  let host = 'unknown host';
  try {
    // URL.host excludes userinfo; disclose the destination, not credentials.
    host = new URL(src).host || 'unknown host';
  } catch {
    // Upstream parsers validate schemes; keep the consent UI safe on malformed data.
  }

  if (!requested) {
    return (
      <div className="md-image-consent" role="group" aria-label={t('chat.remoteImageConsent', { host })}>
        {alt && <span className="md-image-alt">{alt}</span>}
        <span className="md-image-host">{t('chat.remoteImageConsent', { host })}</span>
        <button
          type="button"
          className="md-image-load"
          aria-label={t('chat.loadRemoteImage', { host })}
          onClick={() => {
            setFailed(false);
            setRequested(true);
          }}
        >
          {t('chat.loadRemoteImage')}
        </button>
      </div>
    );
  }

  return (
    <figure className="md-image-figure">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="md-img"
        onError={() => setFailed(true)}
      />
      {failed && <p className="md-image-error" role="alert">{t('chat.remoteImageLoadFailed')}</p>}
      <button
        type="button"
        className="md-image-hide"
        onClick={() => {
          setRequested(false);
          setFailed(false);
        }}
      >
        {t('chat.hideRemoteImage')}
      </button>
    </figure>
  );
}
