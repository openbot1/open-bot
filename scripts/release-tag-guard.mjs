const SHA_RE = /^[a-f0-9]{40}$/i;
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function isSupportedReleaseTag(tag, version) {
  if (typeof version !== 'string' || !VERSION_RE.test(version) || typeof tag !== 'string') return false;
  const escapedVersion = version.split('.').join('\\.');
  const pattern = new RegExp(
    '^v' + escapedVersion + '(?:-(?:dogfood|nightly|lab)(?:\\.[0-9A-Za-z.-]+)?)?$',
  );
  return pattern.test(tag);
}

/**
 * Resolve lightweight or annotated Git tags through the GitHub API and bind
 * the final commit to the immutable source SHA that was built or signed.
 */
export async function assertReleaseTagPinned({
  repository,
  tag,
  sourceSha,
  token,
  version,
  fetchImpl = fetch,
}) {
  if (typeof repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error('Invalid GitHub repository name for release-tag verification.');
  }
  if (!isSupportedReleaseTag(tag, version)) {
    throw new Error('Release tag ' + String(tag) + ' does not match root version ' + String(version) + '.');
  }
  if (typeof sourceSha !== 'string' || !SHA_RE.test(sourceSha)) {
    throw new Error('Release source SHA must be a full 40-character commit SHA.');
  }
  if (typeof token !== 'string' || token.trim() === '') {
    throw new Error('Missing GitHub token for remote release-tag verification.');
  }
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required.');

  const apiBase = 'https://api.github.com/repos/' + repository;
  const headers = {
    Authorization: 'Bearer ' + token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const getJson = async (route, purpose) => {
    const response = await fetchImpl(apiBase + route, { headers });
    if (!response || !response.ok) {
      throw new Error('GitHub API failed while ' + purpose + ': HTTP ' + (response?.status ?? 'unknown') + '.');
    }
    return response.json();
  };

  const ref = await getJson('/git/ref/tags/' + encodeURIComponent(tag), 'resolving the release tag');
  let object = ref?.object;
  if (!object || typeof object.sha !== 'string' || typeof object.type !== 'string') {
    throw new Error('GitHub returned an invalid release-tag reference object.');
  }

  for (let depth = 0; object.type === 'tag' && depth < 5; depth += 1) {
    const annotated = await getJson(
      '/git/tags/' + encodeURIComponent(object.sha),
      'dereferencing an annotated release tag',
    );
    object = annotated?.object;
    if (!object || typeof object.sha !== 'string' || typeof object.type !== 'string') {
      throw new Error('GitHub returned an invalid annotated release-tag object.');
    }
  }

  if (object.type !== 'commit' || !SHA_RE.test(object.sha)) {
    throw new Error('Release tag did not resolve to a commit within five annotated-tag levels.');
  }
  if (object.sha.toLowerCase() !== sourceSha.toLowerCase()) {
    throw new Error('Release tag ' + tag + ' resolves to ' + object.sha + ', not the approved source SHA ' + sourceSha + '.');
  }
  return { repository, tag, sourceSha: object.sha };
}
