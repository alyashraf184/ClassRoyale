// Requirement 91: the third-party payment gateway is Stripe in TEST mode (its sandbox).
// Students enter card details on Stripe's hosted Checkout page, so card numbers, CVVs and
// gateway passwords never reach this server; only the Checkout session and payment ids do.
let client = null;
let override = null;

// Tests replace Stripe with a stub that has the same two calls.
export function setPaymentGatewayForTests(gateway) {
  override = gateway;
  client = null;
}

async function gateway() {
  if (override) return override;
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw Object.assign(new Error('Card payments are not configured. Add a Stripe test key (STRIPE_SECRET_KEY) to the server settings.'), { status: 503 });
  // Sandbox only: a live key would charge real cards.
  if (!key.startsWith('sk_test_')) throw Object.assign(new Error('Card payments accept only a Stripe test-mode key (sk_test_…).'), { status: 503 });
  if (!client) {
    // Load the SDK when card checkout is used so other API routes can start independently.
    try {
      const { default: Stripe } = await import('stripe');
      client ??= new Stripe(key);
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
      throw Object.assign(new Error('Card payments are temporarily unavailable because the Stripe SDK is missing.', { cause: error }), { status: 503 });
    }
  }
  return client;
}

const egp = (minor) => `EGP ${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// One line per course, priced exactly as the approved request itemises it (requirement 88).
export async function createCheckoutSession({ request, email, successUrl, cancelUrl }) {
  const stripe = await gateway();
  return stripe.checkout.sessions.create({
    mode: 'payment',
    client_reference_id: String(request._id),
    metadata: { requestId: String(request._id), studentId: String(request.student) },
    ...(email ? { customer_email: email } : {}),
    line_items: request.courses.map((course) => ({
      quantity: 1,
      price_data: {
        currency: 'egp',
        unit_amount: course.costMinor,
        product_data: {
          name: `${course.courseCode} – ${course.courseName}`,
          description: `${course.creditHours} credit hours × ${egp(course.costMinor / course.creditHours)} (${course.isRepeat ? 'repeat' : 'new'} course)`,
        },
      },
    })),
    success_url: successUrl,
    cancel_url: cancelUrl,
  });
}

export async function retrieveCheckoutSession(sessionId) {
  const stripe = await gateway();
  return stripe.checkout.sessions.retrieve(sessionId);
}
