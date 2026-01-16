/**
 * @swagger
 * /health:
 *   get:
 *     summary: Health check
 *     responses:
 *       200:
 *         description: Server & DB are healthy
 */

/**
 * @swagger
 * /orders:
 *   post:
 *     summary: Create order
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               orderType:
 *                 type: string
 *               tableNo:
 *                 type: string
 *     responses:
 *       200:
 *         description: Order created
 */

/**
 * @swagger
 * /orders/{orderId}/items:
 *   post:
 *     summary: Add item to order
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               menuItemId:
 *                 type: string
 *               qty:
 *                 type: number
 *               price:
 *                 type: number
 *     responses:
 *       200:
 *         description: Item added
 */

/**
 * @swagger
 * /orders/{orderId}/status:
 *   patch:
 *     summary: Update order status (KDS / POS)
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               status:
 *                 type: string
 */

/**
 * @swagger
 * /orders/{orderId}/override-complete:
 *   post:
 *     summary: POS override complete order
 */

/**
 * @swagger
 * /orders/{orderId}/bill:
 *   post:
 *     summary: Create bill from order
 */

/**
 * @swagger
 * /bills/{billId}/payments:
 *   post:
 *     summary: Add payment to bill
 */

/**
 * @swagger
 * /bills/{billId}/print:
 *   post:
 *     summary: Print bill (non-blocking)
 */

/**
 * @swagger
 * /bills/{billId}/cancel:
 *   post:
 *     summary: Cancel bill and refund
 */

/**
 * @swagger
 * /orders/{orderId}/cancel:
 *   post:
 *     summary: Cancel order
 */

/**
 * @swagger
 * /day-close:
 *   post:
 *     summary: Day close (Z-report)
 */

/**
 * @swagger
 * /kds/items/{menuItemId}:
 *   patch:
 *     summary: Enable / Disable menu item (KDS)
 */