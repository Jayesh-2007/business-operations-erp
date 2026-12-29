import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import productRoutes from './routes/product.routes.js';
import workCenterRoutes from './routes/workCenter.routes.js';
import bomRoutes from './routes/bom.routes.js';
import vendorRoutes from './routes/vendor.routes.js';
import purchaseRoutes from './routes/purchase.routes.js';
import customerRoutes from './routes/customer.routes.js';
import salesRoutes from './routes/sales.routes.js';
import manufacturingRoutes from './routes/manufacturing.routes.js';
import auditRoutes from './routes/audit.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import assistantRoutes from './routes/assistant.routes.js';
import { notFoundHandler, errorHandler } from './middleware/error.middleware.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));

  if (env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  app.use('/api/v1/health', healthRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/products', productRoutes);
  app.use('/api/v1/work-centers', workCenterRoutes);
  app.use('/api/v1/boms', bomRoutes);
  app.use('/api/v1/vendors', vendorRoutes);
  app.use('/api/v1/purchase-orders', purchaseRoutes);
  app.use('/api/v1/customers', customerRoutes);
  app.use('/api/v1/sales-orders', salesRoutes);
  app.use('/api/v1/manufacturing-orders', manufacturingRoutes);
  app.use('/api/v1/audit-logs', auditRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1/assistant', assistantRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
