/**
 * Verifies that an incoming Next.js Route Handler request belongs to an
 * authenticated admin or staff member by validating cookies or Bearer token
 * against the Express backend /api/auth/me endpoint.
 */
export async function verifyAdminRequest(req) {
  const backendUrl = process.env.BACKEND_URL || 'http://127.0.0.1:5000';
  const headers = {};
  const authHeader = req.headers.get('authorization');
  const cookieHeader = req.headers.get('cookie');

  if (authHeader) headers.authorization = authHeader;
  if (cookieHeader) headers.cookie = cookieHeader;

  if (!authHeader && !cookieHeader) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  try {
    const res = await fetch(`${backendUrl}/api/auth/me`, {
      method: 'GET',
      headers,
      cache: 'no-store'
    });

    if (!res.ok) {
      return { ok: false, status: 401, error: 'Invalid or expired session.' };
    }

    const json = await res.json();
    const user = json?.data?.user || json?.user;
    if (!user || (user.role !== 'admin' && user.role !== 'staff')) {
      return { ok: false, status: 403, error: 'Admin privileges required.' };
    }

    return { ok: true, user };
  } catch (err) {
    console.error('Admin auth verification failed:', err.message);
    return { ok: false, status: 503, error: 'Authentication service unavailable.' };
  }
}
