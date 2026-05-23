export const ERROR_CODES = {
  INVALID_REQUEST: 'invalid_request',
  INPUT_TOO_LONG: 'input_too_long',
  INVALID_JSON: 'invalid_json',
  CORS_REJECTED: 'cors_rejected',
  NOT_FOUND: 'not_found',
  PAYLOAD_TOO_LARGE: 'payload_too_large',
  RATE_LIMITED: 'rate_limited',
  INTERNAL_SERVER_ERROR: 'internal_server_error',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
