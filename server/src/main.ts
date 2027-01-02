import FastifyHelmet from '@fastify/helmet';
import FastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { SESSION_COOKIE_NAMES } from '@viewtube/shared';
import cluster from 'cluster';
import fs from 'fs';
import { access, mkdir } from 'fs/promises';
import path from 'path';
import { ConfigurationService } from 'server/core/configuration/configuration.service';
import * as webPush from 'web-push';
import { version } from '../../package.json';
import { AdminService, INSTANCE_STATE_CHANGED } from './admin/admin.service';
import { AppClusterService } from './app-cluster.service';
import { AppModule } from './app.module';
import { registerSessionCookieHooks } from './auth/session/session-cookie';
import { contentSecurityPolicy, registerCspNonce } from './common/content-security-policy';
import { logger } from './common/logger';
import { ModuleType } from './common/module.type';
import { checkRedisConnection } from './common/redis.connection';
import { registerFastifyPlugin } from './common/registerFastifyPlugin';
import { LimitsService } from './limits/limits.service';
import metadata from './metadata';
import { NuxtService } from './nuxt/nuxt.service';
import { SetupService } from './setup/setup.service';
import { SubscriptionsService } from './user/subscriptions/subscriptions.service';

declare const module: ModuleType;

const bootstrap = async () => {
  // A reverse proxy connects from a private address. Anyone else could forge `X-Forwarded-For`.
  const adapter = new FastifyAdapter({ trustProxy: ['loopback', 'linklocal', 'uniquelocal'] });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    bufferLogs: true,
    logger
  });
  global.nestApp = app;

  // SABR posts protobuf bodies to /api/videoplayback. Nest registers routes on the root
  // instance, so this parser applies app-wide.
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addContentTypeParser(
    'application/x-protobuf',
    { parseAs: 'buffer' },
    (_request: unknown, payload: Buffer, done: (err: Error | null, body?: Buffer) => void) =>
      done(null, payload)
  );

  const configService = app.get(ConfigService);
  const adminService = app.get(AdminService);
  await adminService.applyInstanceState();
  AppClusterService.onBroadcast(
    INSTANCE_STATE_CHANGED,
    () => void adminService.applyInstanceState()
  );

  const isProduction = configService.get('NODE_ENV') === 'production';
  logger.log(`Running in ${isProduction ? 'production' : 'development'} mode`);
  logger.log(
    `Registration is ${process.env.NUXT_PUBLIC_REGISTRATION_ENABLED === 'true' ? 'enabled' : 'disabled'}`
  );
  logger.log(`Login is required everywhere: ${global.requireLoginEverywhere}`);
  if (process.env.VIEWTUBE_EGRESS_URL && process.env.VIEWTUBE_PROXY_URL) {
    logger.warn('VIEWTUBE_PROXY_URL is not used for YouTube while VIEWTUBE_EGRESS_URL is set');
  }
  const limitLevel = app.get(LimitsService).level;
  logger.log(`Limits for visitors: ${limitLevel ? `${limitLevel}x` : 'off'}`);

  await checkRedisConnection();

  webPush.setVapidDetails(
    'https://github.com/ViewTube/viewtube',
    ConfigurationService.publicVapidKey ?? '',
    ConfigurationService.privateVapidKey ?? ''
  );

  global.__basedir = __dirname;
  if (configService.get('VIEWTUBE_DATA_DIRECTORY')) {
    global.__basedir = configService.get('VIEWTUBE_DATA_DIRECTORY');
  }
  if (!isProduction) {
    global.__basedir = path.join(__dirname, global.__basedir);
  }

  if (isProduction) {
    const channelsDir = `${global.__basedir}/channels`;
    const profilesDir = `${global.__basedir}/profiles`;
    try {
      await access(channelsDir);
    } catch {
      await mkdir(channelsDir);
    }
    try {
      await access(profilesDir);
    } catch {
      await mkdir(profilesDir);
    }
  }

  const subscriptionsService = app.get(SubscriptionsService);
  void subscriptionsService.initializeSubscriptionTask();

  const allowedOrigin = configService.get<string>('VIEWTUBE_CORS_ORIGIN');

  registerCspNonce(fastify);
  await registerFastifyPlugin(app, FastifyHelmet, {
    contentSecurityPolicy,
    crossOriginResourcePolicy: { policy: allowedOrigin ? 'cross-origin' : 'same-origin' },
    // Applies to every service on the same host name, so it is up to the reverse proxy
    strictTransportSecurity: false
  });

  registerSessionCookieHooks(fastify);
  fastify.addHook('onSend', async (_request, reply) => {
    if (reply.hasHeader('set-cookie')) reply.header('cache-control', 'private, no-store');
  });
  await registerFastifyPlugin(app, FastifyMultipart);

  // NUXT
  if (isProduction) {
    const nuxtService = app.get(NuxtService);
    await nuxtService.init();
    await registerFastifyPlugin(app, fastifyStatic, {
      root: path.resolve(nuxtService.nuxtPath, 'public'),
      serve: false
    });
  }

  // NEST
  const port = configService.get<number>('PORT');

  // CORS
  if (isProduction && allowedOrigin) {
    app.enableCors({
      origin: allowedOrigin,
      credentials: true
    });
  }

  // SWAGGER DOCS
  const documentOptions = new DocumentBuilder()
    .setTitle('ViewTube API')
    .setDescription('ViewTube, an alternative YouTube frontend.')
    .setVersion(`Version ${version}`)
    .setLicense('AGPLv3', 'https://raw.githubusercontent.com/viewtube/viewtube/development/LICENSE')
    .addCookieAuth(SESSION_COOKIE_NAMES.secure)
    .build();

  await SwaggerModule.loadPluginMetadata(metadata);
  const swaggerDocument = SwaggerModule.createDocument(app, documentOptions);

  if (process.env.GENERATE_SWAGGER === 'true') {
    fs.writeFileSync('./swagger-spec.json', JSON.stringify(swaggerDocument));
    process.exit(0);
  }

  SwaggerModule.setup('/api', app, swaggerDocument);

  app.enableShutdownHooks();

  // START
  await app.listen(port, '::', (err, _address) => {
    if (err) {
      logger.error(err);
      process.exit(1);
    }
    if ((cluster.worker && cluster.worker.id === 1) || !AppClusterService.isClustered) {
      logger.log(`Server listening on ${_address}`);
      void app.get(SetupService).logTokenIfRequired();
    }
  });

  if (module.hot) {
    module.hot.accept();
    module.hot.dispose(() => app.close());
  }
};

const runBootstrap = async () => {
  await ConfigurationService.initializeEnvironment();

  if (AppClusterService.isClustered) {
    if (cluster.worker && cluster.worker.id === 1) {
      logger.log('Starting in clustered mode');
    }
    AppClusterService.clusterize(bootstrap);
  } else {
    logger.log('Starting with single node');
    await bootstrap();
  }
};

process.on('warning', e => {
  if (process.env.NODE_ENV === 'production') return;
  logger.warn(e);
  logger.warn(e.stack);
});
runBootstrap();
