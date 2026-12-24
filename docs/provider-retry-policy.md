# Provider retry policy

The worker performs at most three automatic retries (four total attempts) for failures known to occur before a request is delivered: DNS resolution errors, connection errors, and connection timeouts. It also retries an explicit HTTP 429 rate-limit response. Delays use bounded exponential backoff (2, 4, and 8 seconds); a numeric `Retry-After` value is honored but capped at 30 seconds.

The worker deliberately does not retry read or write timeouts, malformed responses, authentication/configuration errors, or HTTP 5xx responses. In those cases the provider may already have accepted and billed the generation, so retrying could create duplicate output and charges. The existing persisted-result journal still protects the completion callback path after a result has been generated and saved.

Automatic provider retries occur within the same worker attempt and do not increment the user's manual task retry counter. If the bounded retry policy is exhausted, the task follows the existing failure and manual-retry lifecycle.
