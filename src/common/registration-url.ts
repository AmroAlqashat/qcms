import type { Request } from 'express';

export const registrationUrl = (request: Request) =>
  `${request.protocol}://${request.get('host')}/students/registration`;
