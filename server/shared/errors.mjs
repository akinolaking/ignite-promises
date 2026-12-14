export class Problem extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const bad = (message = 'Invalid request') => { throw new Problem(400, message); };
