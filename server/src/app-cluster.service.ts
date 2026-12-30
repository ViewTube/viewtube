import { Injectable, Logger } from '@nestjs/common';
import cluster from 'cluster';
import os from 'os';

const cpuCount = os.cpus().length;

@Injectable()
export class AppClusterService {
  private static readonly logger = new Logger('AppClusterService');

  static get isClustered() {
    if (!this._clustered) {
      const production = process.env.NODE_ENV === 'production';
      const clusterEnabled = !(
        Boolean(process.env.VIEWTUBE_CLUSTERED) === false ||
        process.env.VIEWTUBE_CLUSTERED === 'false'
      );
      this._clustered = Boolean(production && clusterEnabled);
    }

    return this._clustered;
  }

  private static _clustered = null;

  static broadcast(message: string): void {
    if (cluster.isWorker) process.send(message);
  }

  static onBroadcast(message: string, listener: () => void): void {
    if (!cluster.isWorker) return;
    process.on('message', received => {
      if (received === message) listener();
    });
  }

  static clusterize(bootstrap: () => void): void {
    if (cluster.isPrimary) {
      this.logger.log(`Primary node started: pid ${process.pid}`);
      for (let i = 0; i < cpuCount; i++) {
        cluster.fork();
      }
      cluster.on('message', (sender, message) => {
        Object.values(cluster.workers)
          .filter(worker => worker.id !== sender.id)
          .forEach(worker => worker.send(message));
      });
      cluster.on('exit', (worker, code, _signal) => {
        this.logger.warn(`Worker ${worker.process.pid} died with code ${code}. Restarting worker.`);
        cluster.fork();
      });
    } else {
      this.logger.log(`Worker node started: pid ${process.pid}`);
      bootstrap();
    }
  }
}
