const OPTION_ARG_PREFIX = "-";
const REF_SEGMENT_SEPARATOR = "/";
const REF_DOT = ".";
const REF_LOCK_SUFFIX = ".lock";
const REF_RANGE_SEQUENCE = "..";
const REF_REFLOG_SEQUENCE = "@{";
const FORBIDDEN_REF_CHARACTERS = /[~^:?*[\\]/;
const WHITESPACE_CHARACTER = /\s/;
const ASCII_SPACE_CODE = 0x20;
const DELETE_CHARACTER_CODE = 0x7f;

function isValidRefSegment(segment: string): boolean {
  return segment !== "" && !segment.startsWith(REF_DOT) && !segment.endsWith(REF_LOCK_SUFFIX);
}

function containsForbiddenAsciiByte(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= ASCII_SPACE_CODE || code === DELETE_CHARACTER_CODE) {
      return true;
    }
  }
  return false;
}

/**
 * Git permits non-ASCII whitespace in branch names. A name passed as a
 * revision argument must also be safe from interpretation as an option.
 */
export function isSafeGitRefArgument(refName: string): boolean {
  if (refName === "") {
    return false;
  }
  if (refName.startsWith(OPTION_ARG_PREFIX)) {
    return false;
  }
  if (refName.endsWith(REF_DOT)) {
    return false;
  }
  if (refName.includes(REF_RANGE_SEQUENCE) || refName.includes(REF_REFLOG_SEQUENCE)) {
    return false;
  }
  if (FORBIDDEN_REF_CHARACTERS.test(refName)) {
    return false;
  }
  if (containsForbiddenAsciiByte(refName)) {
    return false;
  }

  return refName.split(REF_SEGMENT_SEPARATOR).every(isValidRefSegment);
}

/** Checkout and push apply the extension's input policy to user-supplied names. */
export function isValidRefName(refName: string): boolean {
  return !WHITESPACE_CHARACTER.test(refName) && isSafeGitRefArgument(refName);
}

/**
 * Check the shape of a remote name only. Membership in the registered remotes
 * is verified separately against the current `git remote` output.
 */
export function isSafeRemoteName(remoteName: string): boolean {
  return remoteName !== "" && !remoteName.startsWith(OPTION_ARG_PREFIX);
}
