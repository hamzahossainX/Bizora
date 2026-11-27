import { apiError, json, type MockRequest, type MockResponse } from '../http';
import * as categories from './categories';
import * as content from './content';
import * as customers from './customers';
import * as dashboard from './dashboard';
import * as inventory from './inventory';
import * as media from './media';
import * as newsletter from './newsletter';
import * as orders from './orders';
import * as products from './products';
import * as session from './session';
import * as settings from './settings';

export function handleAdminRequest(req: MockRequest): MockResponse {
  const method = req.method.toUpperCase();
  const path = req.path;

  // Public / auth routes
  if (method === 'POST' && path === '/admin/auth/sign-in') {
    return session.signIn(req);
  }
  if (method === 'POST' && path === '/admin/auth/sign-out') {
    return session.signOut(req);
  }

  // All other admin routes require staff session
  const staffAuth = session.requireStaff(req);
  if ('status' in staffAuth) {
    return staffAuth;
  }

  if (method === 'GET' && path === '/admin/auth/me') {
    return session.me(req);
  }

  if (method === 'GET' && path === '/admin/meta') {
    return json(200, {
      maxUploadBytes: 5242880,
      allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxImagesPerProduct: 12,
      badges: ['new', 'sale', 'bestseller'],
      orderStatusTransitions: {
        placed: ['processing', 'cancelled'],
        processing: ['shipped', 'cancelled'],
        shipped: ['delivered'],
        delivered: [],
        cancelled: [],
      },
      paymentStatusTransitions: {
        pending: ['paid'],
        paid: ['refunded'],
        refunded: [],
      },
    });
  }

  if (method === 'GET' && path === '/admin/dashboard') {
    return dashboard.getDashboard(req.query);
  }

  // Products routes
  if (method === 'GET' && path === '/admin/products') {
    return products.listProducts(req.query);
  }
  if (method === 'POST' && path === '/admin/products') {
    const adminAuth = session.requireAdmin(req);
    if ('status' in adminAuth) return adminAuth;
    return products.createProduct(req);
  }

  const productStatusMatch = path.match(/^\/admin\/products\/([^/]+)\/status$/);
  if (productStatusMatch) {
    const id = decodeURIComponent(productStatusMatch[1]);
    if (method === 'PATCH') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return products.setStatus(req, id);
    }
  }

  const productMatch = path.match(/^\/admin\/products\/([^/]+)$/);
  if (productMatch) {
    const id = decodeURIComponent(productMatch[1]);
    if (method === 'GET') {
      return products.getProduct(id);
    }
    if (method === 'PATCH') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return products.updateProduct(req, id);
    }
  }

  // Categories routes
  if (method === 'GET' && path === '/admin/categories') {
    return categories.listCategories();
  }
  if (method === 'POST' && path === '/admin/categories/reorder') {
    const adminAuth = session.requireAdmin(req);
    if ('status' in adminAuth) return adminAuth;
    return categories.reorderCategories(req);
  }
  if (method === 'POST' && path === '/admin/categories') {
    const adminAuth = session.requireAdmin(req);
    if ('status' in adminAuth) return adminAuth;
    return categories.createCategory(req);
  }

  const categoryMatch = path.match(/^\/admin\/categories\/([^/]+)$/);
  if (categoryMatch) {
    const id = decodeURIComponent(categoryMatch[1]);
    if (method === 'PATCH') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return categories.updateCategory(req, id);
    }
    if (method === 'DELETE') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return categories.removeCategory(id);
    }
  }

  // Inventory routes
  if (method === 'GET' && path === '/admin/inventory') {
    return inventory.listInventory(req.query);
  }
  if (method === 'POST' && path === '/admin/inventory/adjust') {
    const adminAuth = session.requireAdmin(req);
    if ('status' in adminAuth) return adminAuth;
    return inventory.adjust(req);
  }

  // Media routes
  if (method === 'GET' && path === '/admin/media') {
    return media.listMedia(req.query);
  }
  if (method === 'POST' && path === '/admin/media') {
    const adminAuth = session.requireAdmin(req);
    if ('status' in adminAuth) return adminAuth;
    return media.uploadMedia(req);
  }

  const mediaMatch = path.match(/^\/admin\/media\/([^/]+)$/);
  if (mediaMatch) {
    const id = decodeURIComponent(mediaMatch[1]);
    if (method === 'PATCH') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return media.updateMedia(req, id);
    }
    if (method === 'DELETE') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return media.deleteMedia(req, id);
    }
  }

  // Orders routes
  if (method === 'GET' && path === '/admin/orders') {
    return orders.listOrders(req.query);
  }

  const orderMatch = path.match(/^\/admin\/orders\/([^/]+)$/);
  if (orderMatch) {
    const orderNumber = decodeURIComponent(orderMatch[1]);
    if (method === 'GET') {
      return orders.getOrder(orderNumber);
    }
    if (method === 'PATCH') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return orders.updateOrder(req, orderNumber);
    }
  }

  // Customers routes
  if (method === 'GET' && path === '/admin/customers') {
    return customers.listCustomers(req.query);
  }

  const customerMatch = path.match(/^\/admin\/customers\/([^/]+)$/);
  if (customerMatch) {
    const id = decodeURIComponent(customerMatch[1]);
    if (method === 'GET') {
      return customers.getCustomer(id);
    }
  }

  // Content routes
  if (method === 'GET' && path === '/admin/content/home') {
    return content.getHome();
  }
  if (method === 'PATCH' && path === '/admin/content/home') {
    const adminAuth = session.requireAdmin(req);
    if ('status' in adminAuth) return adminAuth;
    return content.updateHome(req);
  }

  // Settings routes
  if (method === 'GET' && path === '/admin/settings') {
    return settings.getSettings();
  }
  if (method === 'PATCH' && path === '/admin/settings/store') {
    const adminAuth = session.requireAdmin(req);
    if ('status' in adminAuth) return adminAuth;
    return settings.updateStore(req);
  }
  if (method === 'POST' && path === '/admin/settings/shipping-methods') {
    const adminAuth = session.requireAdmin(req);
    if ('status' in adminAuth) return adminAuth;
    return settings.createShippingMethod(req);
  }

  const shippingMethodMatch = path.match(/^\/admin\/settings\/shipping-methods\/([^/]+)$/);
  if (shippingMethodMatch) {
    const id = decodeURIComponent(shippingMethodMatch[1]);
    if (method === 'PATCH') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return settings.updateShippingMethod(req, id);
    }
    if (method === 'DELETE') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return settings.deleteShippingMethod(req, id);
    }
  }

  const paymentMethodMatch = path.match(/^\/admin\/settings\/payment-methods\/([^/]+)$/);
  if (paymentMethodMatch) {
    const id = decodeURIComponent(paymentMethodMatch[1]);
    if (method === 'PATCH') {
      const adminAuth = session.requireAdmin(req);
      if ('status' in adminAuth) return adminAuth;
      return settings.setPaymentEnabled(req, id);
    }
  }

  // Newsletter routes
  if (method === 'GET' && path === '/admin/newsletter') {
    return newsletter.listNewsletter(req.query);
  }

  return apiError(404, 'NOT_FOUND', 'Not found.');
}
