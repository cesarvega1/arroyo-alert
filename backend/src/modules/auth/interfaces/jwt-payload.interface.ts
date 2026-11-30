export interface JwtPayload {
  sub: string;
  tokenType: 'access';
  jti: string;
}

export interface VerifiedJwtPayload extends JwtPayload {
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}
