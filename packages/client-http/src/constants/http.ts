// HTTP STATUS CODES //

/** HTTP 405 Method Not Allowed status code for unsupported HTTP methods */
export const HTTP_STATUS_METHOD_NOT_ALLOWED = 405;
/** HTTP 401 Unauthorized status code for authentication errors */
export const HTTP_STATUS_UNAUTHORIZED = 401;
/** HTTP 502 Bad Gateway status code for a server its proxy cannot reach */
export const HTTP_STATUS_BAD_GATEWAY = 502;
/** HTTP 503 Service Unavailable status code for a server that is stopping */
export const HTTP_STATUS_SERVICE_UNAVAILABLE = 503;
/** HTTP 504 Gateway Timeout status code for a server its proxy gave up on */
export const HTTP_STATUS_GATEWAY_TIMEOUT = 504;
/** statuses of a server that is likely to be back soon */
export const HTTP_STATUSES_UNAVAILABLE = [
  HTTP_STATUS_BAD_GATEWAY,
  HTTP_STATUS_SERVICE_UNAVAILABLE,
  HTTP_STATUS_GATEWAY_TIMEOUT,
];
