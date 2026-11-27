import { apiError, json, type MockRequest, type MockResponse } from '../http';
import * as categories from './categories';
import * as dashboard from './dashboard';
import * as products from './products';
import * as session from './session';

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

  return apiError(404, 'NOT_FOUND', 'Not found.');
}
