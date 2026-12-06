// An expected failure, such as bad input or a sold-out tier.
// Code should check `code`; `message` is written for people.
// `details` is optional extra facts for the caller, such as when a ticket was first used.
export class DomainError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}