import Joi from 'joi';

export const validationSchema = Joi.object({
  // These have a usable default value
  PORT: Joi.number().default(8066),

  VIEWTUBE_LOCATION: Joi.string().optional(),
  VIEWTUBE_SPONSORBLOCK_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('https://sponsor.ajay.app'),
  VIEWTUBE_RETURNYOUTUBEDISLIKE_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('https://returnyoutubedislikeapi.com'),
  VIEWTUBE_SUBSCRIPTION_INTERVAL_TIME: Joi.number().positive().integer().greater(0).default(60),

  VIEWTUBE_DATABASE_HOST: Joi.string().default('localhost'),
  VIEWTUBE_DATABASE_PORT: Joi.number().default(27017),
  VIEWTUBE_DATABASE_USER: Joi.string().optional(),
  VIEWTUBE_DATABASE_PASSWORD: Joi.string().optional(),

  VIEWTUBE_REDIS_HOST: Joi.string().default('localhost'),
  VIEWTUBE_REDIS_PORT: Joi.number().default(6379),
  VIEWTUBE_REDIS_PASSWORD: Joi.string().optional(),

  VIEWTUBE_DATA_DIRECTORY: Joi.string().default('/data'),
  VIEWTUBE_CLUSTERED: Joi.boolean().default(false),

  // These are not required for ViewTube to run
  VIEWTUBE_SETUP_TOKEN: Joi.string().min(16).optional(),
  VIEWTUBE_CORS_ORIGIN: Joi.string().optional(),
  VIEWTUBE_PO_TOKEN: Joi.string().optional(),
  VIEWTUBE_VISITOR_DATA: Joi.string().optional(),
  VIEWTUBE_PROXY_URL: Joi.string().uri().optional(),
  VIEWTUBE_MINTER_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .optional(),
  VIEWTUBE_EGRESS_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .optional(),
  VIEWTUBE_EVENT_LOG_DIRECTORY: Joi.string().optional(),
  VIEWTUBE_EVENT_LOG_RETENTION_DAYS: Joi.number().positive().integer().default(30)
});
