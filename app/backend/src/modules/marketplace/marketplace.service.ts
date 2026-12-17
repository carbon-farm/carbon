import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchStatus, Order, OrderPaymentStatus, OrderStatus, Prisma, Product, Role, StockMovementType, VendorProfile } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UploadsService } from '../uploads/uploads.service';
import { HariharaaService } from '../hariharaa/hariharaa.service';
import { bi } from '../../common/i18n';
import { SubmitVendorProfileDto, VerifyVendorDto } from './dto/vendor-profile.dto';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/create-category.dto';
import { AddressesService } from '../addresses/addresses.service';
import { addressSnapshot, formatAddress } from '../addresses/address-format';
import { MAX_CATEGORY_LEVEL, levelOf, resolveCategoryIds } from './category-tree';
import { AdjustStockDto, CreateProductDto, UpdateProductDto } from './dto/product.dto';
import { giveStock, recordMovement, roundMoney, takeStock } from './stock-ledger';
import { recommend } from './recommend';
import { isUniqueViolation, MAX_NUMBER_ATTEMPTS, numberPrefix, withSequence } from '../../common/readable-number';
import { StockAlertsService } from './stock-alerts.service';
import { AddToCartDto, GuestCartDto } from './dto/cart.dto';
import { CheckoutDto } from './dto/checkout.dto';
import { SubmitReviewDto } from './dto/review.dto';
import { SetDispatchStatusDto } from './dto/dispatch-status.dto';

// Interactive transactions default to a 5s limit; checkout/cancel make several round trips to a
// remote database and simultaneous buyers of one product queue on its stock row, so allow longer.
const TX_OPTIONS = { maxWait: 15000, timeout: 30000 };

const PRODUCT_INCLUDE = {
  category: true,
  vendor: { select: { id: true, businessName: true } },
} as const;

// Modules 6/9 — Marketplace, built as a working catalog+cart+order loop with
// Payment/Finance deliberately deferred (see schema.prisma's note on this
// module for the full reasoning). Vendor approval, product oversight, and
// order fulfillment are Administrator-only per the Charter's explicit
// Administration/Moderation split for this module specifically.
@Injectable()
export class MarketplaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly uploads: UploadsService,
    private readonly hariharaa: HariharaaService,
    private readonly addresses: AddressesService,
    private readonly stockAlerts: StockAlertsService,
  ) {}

  // One catalog, one cart: anyone can browse and fill a cart. What membership unlocks in
  // the shop is CHECKOUT — a member without an active membership (paid or granted free)
  // is stopped here, on the server, not just hidden in the screens.
  private async assertMembershipForCheckout(userId: string, role: Role): Promise<void> {
    if (role !== Role.MEMBER) return; // staff accounts are not subject to membership
    if (!(await this.hariharaa.isActiveSubscriber(userId))) {
      throw new ForbiddenException(bi('An active membership is required to check out', 'చెక్అవుట్ చేయడానికి యాక్టివ్ సభ్యత్వం అవసరం'));
    }
  }

  // ---------- Vendor profile ----------

  async submitVendorProfile(userId: string, dto: SubmitVendorProfileDto): Promise<VendorProfile> {
    const existing = await this.prisma.vendorProfile.findUnique({ where: { userId } });
    const saved = await this.prisma.vendorProfile.upsert({
      where: { userId },
      create: { userId, businessName: dto.businessName, description: dto.description },
      // Resubmitting after a rejection starts the approval clock over —
      // isApproved only ever flips true through an explicit Administrator
      // verify() call, never implicitly by editing the profile.
      update: { businessName: dto.businessName, description: dto.description, isApproved: false, approvedByUserId: null, approvedAt: null },
    });
    await this.audit.log({
      actorId: userId,
      action: existing ? 'vendor.profile.resubmit' : 'vendor.profile.submit',
      entityType: 'VendorProfile',
      entityId: saved.id,
    });
    return saved;
  }

  async getMyVendorProfile(userId: string): Promise<VendorProfile | null> {
    return this.prisma.vendorProfile.findUnique({ where: { userId } });
  }

  async listPendingVendors() {
    return this.prisma.vendorProfile.findMany({
      where: { isApproved: false },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { id: true, name: true, mobileNumber: true } } },
    });
  }

  async verifyVendor(vendorProfileId: string, adminId: string, dto: VerifyVendorDto): Promise<VendorProfile> {
    const profile = await this.prisma.vendorProfile.findUnique({ where: { id: vendorProfileId } });
    if (!profile) throw new NotFoundException(bi('Vendor profile not found', 'విక్రేత ప్రొఫైల్ కనుగొనబడలేదు'));
    if (!dto.approve && !dto.reason) {
      throw new BadRequestException(bi('A reason is required when rejecting a vendor', 'విక్రేతను తిరస్కరించేటప్పుడు కారణం అవసరం'));
    }
    const updated = await this.prisma.vendorProfile.update({
      where: { id: vendorProfileId },
      data: dto.approve ? { isApproved: true, approvedByUserId: adminId, approvedAt: new Date() } : {},
    });
    await this.audit.log({
      actorId: adminId,
      action: dto.approve ? 'vendor.approve' : 'vendor.reject',
      entityType: 'VendorProfile',
      entityId: vendorProfileId,
      metadata: dto.reason ? { reason: dto.reason } : undefined,
    });
    await this.notifications.create(
      profile.userId,
      dto.approve ? 'vendor.approved' : 'vendor.rejected',
      dto.approve
        ? bi('Your vendor account was approved', 'మీ విక్రేత ఖాతా ఆమోదించబడింది')
        : bi('Your vendor application needs changes', 'మీ విక్రేత దరఖాస్తుకు మార్పులు అవసరం'),
      dto.approve
        ? bi('You can now list products', 'ఇప్పుడు మీరు ఉత్పత్తులను జాబితా చేయవచ్చు')
        : bi(dto.reason ?? '', dto.reason ?? ''),
      '/marketplace/vendor',
    );
    return updated;
  }

  // ---------- Categories ----------

  // Flat list of the category tree (Department -> Category -> Sub-category); the screens
  // build the tree from parentId. `level` is 0/1/2 so a picker can indent without recursing.
  async listCategories(includeInactive = false) {
    const rows = await this.prisma.productCategoryMaster.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { products: true } } },
    });
    const nodes = rows.map((r) => ({ id: r.id, parentId: r.parentId }));
    return rows.map(({ _count, ...r }) => ({ ...r, level: levelOf(nodes, r.id), productCount: _count.products }));
  }

  async createCategory(dto: CreateCategoryDto) {
    if (dto.parentId) {
      const all = await this.prisma.productCategoryMaster.findMany({ select: { id: true, parentId: true } });
      if (!all.some((n) => n.id === dto.parentId)) {
        throw new NotFoundException(bi('Parent category not found', 'పేరెంట్ వర్గం కనుగొనబడలేదు'));
      }
      if (levelOf(all, dto.parentId) >= MAX_CATEGORY_LEVEL) {
        throw new BadRequestException(
          bi('Sub-categories are the deepest level — nothing can go under one', 'ఉప-వర్గాలే లోతైన స్థాయి — వాటి కింద ఏదీ చేర్చలేరు'),
        );
      }
    }
    try {
      return await this.prisma.productCategoryMaster.create({
        data: { name: dto.name.trim(), nameTe: dto.nameTe?.trim() || null, parentId: dto.parentId ?? null },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(bi('A category with this name already exists', 'ఈ పేరుతో వర్గం ఇప్పటికే ఉంది'));
      }
      throw err;
    }
  }

  async updateCategory(id: string, dto: UpdateCategoryDto) {
    const existing = await this.prisma.productCategoryMaster.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(bi('Category not found', 'వర్గం కనుగొనబడలేదు'));
    if (dto.isActive === false) {
      const activeChildren = await this.prisma.productCategoryMaster.count({ where: { parentId: id, isActive: true } });
      if (activeChildren > 0) {
        throw new BadRequestException(
          bi('Switch off the categories inside it first', 'ముందుగా దానిలోని వర్గాలను ఆఫ్ చేయండి'),
        );
      }
    }
    try {
      return await this.prisma.productCategoryMaster.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.nameTe !== undefined ? { nameTe: dto.nameTe.trim() || null } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(bi('A category with this name already exists', 'ఈ పేరుతో వర్గం ఇప్పటికే ఉంది'));
      }
      throw err;
    }
  }

  // ---------- Products ----------

  private async getApprovedVendorProfile(userId: string): Promise<VendorProfile> {
    const profile = await this.prisma.vendorProfile.findUnique({ where: { userId } });
    if (!profile || !profile.isApproved) {
      throw new ForbiddenException(bi('Your vendor account is not approved yet', 'మీ విక్రేత ఖాతా ఇంకా ఆమోదించబడలేదు'));
    }
    return profile;
  }

  async createProduct(requester: { userId: string; role: Role }, dto: CreateProductDto): Promise<Product> {
    const vendorId = requester.role === Role.VENDOR ? (await this.getApprovedVendorProfile(requester.userId)).id : null;
    if (dto.categoryId) {
      const category = await this.prisma.productCategoryMaster.findUnique({ where: { id: dto.categoryId } });
      if (!category || !category.isActive) {
        throw new BadRequestException(bi('Choose a category that exists', 'ఉన్న వర్గాన్ని ఎంచుకోండి'));
      }
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          name: dto.name.trim(),
          description: dto.description.trim(),
          price: dto.price,
          unit: dto.unit.trim(),
          stockQuantity: dto.stockQuantity,
          categoryId: dto.categoryId,
          lowStockAt: dto.lowStockAt ?? null,
          requiresBookingDetails: dto.requiresBookingDetails ?? false,
          vendorId,
        },
        include: PRODUCT_INCLUDE,
      });
      // the opening balance is the first line of the product's stock history
      if (dto.stockQuantity > 0) {
        await recordMovement(tx, {
          productId: product.id,
          type: StockMovementType.INITIAL,
          quantityChange: dto.stockQuantity,
          balanceAfter: dto.stockQuantity,
          reason: 'Opening stock when the product was created',
          actorId: requester.userId,
        });
      }
      return product;
    });
    await this.audit.log({
      actorId: requester.userId,
      action: 'product.create',
      entityType: 'Product',
      entityId: created.id,
      metadata: { price: created.price, stockQuantity: created.stockQuantity, sellerIsVendor: !!vendorId },
    });
    return created;
  }

  async updateProduct(productId: string, requester: { userId: string; role: Role }, dto: UpdateProductDto): Promise<Product> {
    const existing = await this.getProductOrThrow(productId);
    await this.assertProductOwnership(existing, requester);
    // Stock is never overwritten blindly: a screen that was opened before an order came in would
    // otherwise put the sold units back. A stock figure in an edit is applied as a recorded stock-take.
    const { stockQuantity, ...fields } = dto;
    if (fields.categoryId) {
      const category = await this.prisma.productCategoryMaster.findUnique({ where: { id: fields.categoryId } });
      if (!category || !category.isActive) {
        throw new BadRequestException(bi('Choose a category that exists', 'ఉన్న వర్గాన్ని ఎంచుకోండి'));
      }
    }
    const before = { price: existing.price, isActive: existing.isActive };
    await this.prisma.product.update({
      where: { id: productId },
      data: {
        ...fields,
        ...(fields.name !== undefined ? { name: fields.name.trim() } : {}),
        ...(fields.description !== undefined ? { description: fields.description.trim() } : {}),
        ...(fields.unit !== undefined ? { unit: fields.unit.trim() } : {}),
      },
    });
    if (stockQuantity !== undefined && stockQuantity !== existing.stockQuantity) {
      await this.adjustStock(productId, requester, { mode: 'SET', quantity: stockQuantity, reason: 'Edited on the product screen' });
    }
    await this.audit.log({
      actorId: requester.userId,
      action: 'product.update',
      entityType: 'Product',
      entityId: productId,
      metadata: { before, changed: Object.keys(fields) },
    });
    return this.getProductOrThrow(productId);
  }

  async uploadProductImage(productId: string, requester: { userId: string; role: Role }, file: Express.Multer.File): Promise<Product> {
    const existing = await this.getProductOrThrow(productId);
    await this.assertProductOwnership(existing, requester);
    const url = await this.uploads.uploadProductImage(productId, file);
    const updated = await this.prisma.product.update({
      where: { id: productId },
      data: { imageUrls: { push: url } },
      include: PRODUCT_INCLUDE,
    });
    await this.audit.log({ actorId: requester.userId, action: 'product.image.upload', entityType: 'Product', entityId: productId });
    return updated;
  }

  // Add stock (received), reduce it (damaged, expired, given away) or set it to a counted figure. Each
  // is one atomic step with a line in the stock history, and a reduction can never take stock
  // below zero.
  async adjustStock(productId: string, requester: { userId: string; role: Role }, dto: AdjustStockDto) {
    const existing = await this.getProductOrThrow(productId);
    await this.assertProductOwnership(existing, requester);
    const reason = dto.reason?.trim() || null;
    if (dto.mode !== 'ADD' && (!reason || reason.length < 3)) {
      throw new BadRequestException(
        bi('Give a short reason for reducing or correcting stock', 'స్టాక్‌ను తగ్గించడానికి లేదా సరిచేయడానికి చిన్న కారణం ఇవ్వండి'),
      );
    }
    if (dto.mode !== 'SET' && dto.quantity < 1) {
      throw new BadRequestException(bi('Enter a quantity of at least 1', 'కనీసం 1 పరిమాణాన్ని నమోదు చేయండి'));
    }

    const result = await this.prisma.$transaction(async (tx) => {
      if (dto.mode === 'ADD') {
        const balance = await giveStock(tx, productId, dto.quantity);
        await recordMovement(tx, { productId, type: StockMovementType.ADD, quantityChange: dto.quantity, balanceAfter: balance, reason, actorId: requester.userId });
        return { balance, change: dto.quantity, type: StockMovementType.ADD };
      }
      if (dto.mode === 'REDUCE') {
        const balance = await takeStock(tx, productId, dto.quantity);
        if (balance === null) {
          const current = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { stockQuantity: true } });
          throw new BadRequestException(
            bi(`Only ${current.stockQuantity} in stock — you cannot reduce by ${dto.quantity}`, `స్టాక్‌లో కేవలం ${current.stockQuantity} ఉన్నాయి — ${dto.quantity} తగ్గించలేరు`),
          );
        }
        await recordMovement(tx, { productId, type: StockMovementType.REDUCE, quantityChange: -dto.quantity, balanceAfter: balance, reason, actorId: requester.userId });
        return { balance, change: -dto.quantity, type: StockMovementType.REDUCE };
      }
      // SET: correct to the counted figure. Applied only if the count did not move underneath us
      // (an order arriving mid-count); otherwise we look again, so the recorded change is exact.
      for (let attempt = 0; attempt < 4; attempt++) {
        const current = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { stockQuantity: true } });
        if (current.stockQuantity === dto.quantity) return { balance: current.stockQuantity, change: 0, type: StockMovementType.SET };
        const won = await tx.product.updateMany({ where: { id: productId, stockQuantity: current.stockQuantity }, data: { stockQuantity: dto.quantity } });
        if (won.count === 1) {
          const change = dto.quantity - current.stockQuantity;
          await recordMovement(tx, { productId, type: StockMovementType.SET, quantityChange: change, balanceAfter: dto.quantity, reason, actorId: requester.userId });
          return { balance: dto.quantity, change, type: StockMovementType.SET };
        }
      }
      throw new BadRequestException(bi('Stock is changing right now — try again', 'స్టాక్ ఇప్పుడు మారుతోంది — మళ్ళీ ప్రయత్నించండి'));
    });

    if (result.change > 0) await this.stockAlerts.afterStockGiven(productId, result.balance - result.change, result.balance);
    if (result.change < 0) await this.stockAlerts.afterStockTaken(productId, result.balance - result.change, result.balance);
    if (result.change !== 0) {
      await this.audit.log({
        actorId: requester.userId,
        action: 'product.stock.adjust',
        entityType: 'Product',
        entityId: productId,
        metadata: { mode: dto.mode, change: result.change, balanceAfter: result.balance, reason },
      });
    }
    return { stockQuantity: result.balance, change: result.change };
  }

  // The product's stock history, newest first, with who did each change.
  async listStockMovements(productId: string, requester: { userId: string; role: Role }) {
    const existing = await this.getProductOrThrow(productId);
    await this.assertProductOwnership(existing, requester);
    const movements = await this.prisma.stockMovement.findMany({ where: { productId }, orderBy: { createdAt: 'desc' }, take: 300 });
    const actorIds = [...new Set(movements.map((m) => m.actorId).filter((x): x is string => !!x))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(actors.map((a) => [a.id, a.name]));
    return { stockQuantity: existing.stockQuantity, movements: movements.map((m) => ({ ...m, actorName: m.actorId ? nameOf.get(m.actorId) ?? null : null })) };
  }

  // "Products that may help" on an advice article: the shop's own products whose names or
  // descriptions share the article's problem and crop words. Only products a visitor could buy
  // (active, in stock, platform-sold or approved vendor).
  async recommendForArticle(articleId: string) {
    const article = await this.prisma.knowledgeArticle.findFirst({
      where: { id: articleId, status: 'PUBLISHED' },
      include: { crop: true, category: true, tags: true },
    });
    if (!article) return [];
    const products = await this.prisma.product.findMany({
      where: { isActive: true, stockQuantity: { gt: 0 }, OR: [{ vendorId: null }, { vendor: { isApproved: true } }] },
      include: PRODUCT_INCLUDE,
    });
    const text = [article.title, article.symptoms, article.problemDescription, article.expertSolution, article.category?.name, ...article.tags.map((t) => t.name)]
      .filter(Boolean)
      .join(' ');
    const ranked = recommend({ text, cropNames: article.crop ? [article.crop.name] : [] }, products.map((p) => ({ id: p.id, name: p.name, description: p.description })));
    const byId = new Map(products.map((p) => [p.id, p]));
    return ranked.map((r) => byId.get(r.id)!).filter(Boolean);
  }

  // Public catalog — only active products from the platform itself
  // (vendorId null) or from an approved vendor. An unapproved vendor's
  // products stay invisible to farmers even if the vendor already created
  // them, same trust gate as Knowledge's PUBLISHED-only farmer visibility.
  async listPublished(categoryId?: string, search?: string) {
    // Browsing a Department or Category includes everything filed beneath it.
    const categoryIds = categoryId ? await resolveCategoryIds(this.prisma, categoryId) : null;
    return this.prisma.product.findMany({
      where: {
        isActive: true,
        OR: [{ vendorId: null }, { vendor: { isApproved: true } }],
        ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      orderBy: { updatedAt: 'desc' },
      include: PRODUCT_INCLUDE,
    });
  }

  async listMineForVendor(userId: string) {
    const profile = await this.prisma.vendorProfile.findUnique({ where: { userId } });
    if (!profile) return [];
    return this.prisma.product.findMany({ where: { vendorId: profile.id }, orderBy: { updatedAt: 'desc' }, include: PRODUCT_INCLUDE });
  }

  async listAllForAdmin() {
    return this.prisma.product.findMany({ orderBy: { updatedAt: 'desc' }, include: PRODUCT_INCLUDE });
  }

  async getById(productId: string, requester: { userId: string; role: Role }): Promise<Product> {
    const found = await this.getProductOrThrow(productId);
    const isOwner = found.vendorId && (await this.prisma.vendorProfile.findUnique({ where: { id: found.vendorId } }))?.userId === requester.userId;
    const isAdmin = requester.role === Role.ADMINISTRATOR;
    if (isOwner || isAdmin) return found;

    const isPublic = found.isActive && (found.vendorId === null || (await this.isVendorApproved(found.vendorId)));
    if (!isPublic) {
      throw new ForbiddenException(bi('This product is not available', 'ఈ ఉత్పత్తి అందుబాటులో లేదు'));
    }
    return found;
  }

  private async isVendorApproved(vendorId: string | null): Promise<boolean> {
    if (!vendorId) return true;
    const vendor = await this.prisma.vendorProfile.findUnique({ where: { id: vendorId } });
    return !!vendor?.isApproved;
  }

  private async getProductOrThrow(productId: string): Promise<Product> {
    const found = await this.prisma.product.findUnique({ where: { id: productId }, include: PRODUCT_INCLUDE });
    if (!found) throw new NotFoundException(bi('Product not found', 'ఉత్పత్తి కనుగొనబడలేదు'));
    return found;
  }

  private async assertProductOwnership(product: Product, requester: { userId: string; role: Role }): Promise<void> {
    if (requester.role === Role.ADMINISTRATOR) return;
    const vendor = product.vendorId ? await this.prisma.vendorProfile.findUnique({ where: { id: product.vendorId } }) : null;
    if (!vendor || vendor.userId !== requester.userId) {
      throw new ForbiddenException(bi('This product does not belong to you', 'ఈ ఉత్పత్తి మీది కాదు'));
    }
  }

  // ---------- Cart ----------

  async setCartItem(userId: string, dto: AddToCartDto) {
    const product = await this.getProductOrThrow(dto.productId);
    if (!product.isActive || !(await this.isVendorApproved(product.vendorId))) {
      throw new BadRequestException(bi('This product is no longer available', 'ఈ ఉత్పత్తి ఇకపై అందుబాటులో లేదు'));
    }
    if (product.stockQuantity < 1) {
      throw new BadRequestException(bi('This product is out of stock', 'ఈ ఉత్పత్తి స్టాక్‌లో లేదు'));
    }
    if (dto.quantity > product.stockQuantity) {
      throw new BadRequestException(
        bi(`Only ${product.stockQuantity} available`, `కేవలం ${product.stockQuantity} మాత్రమే అందుబాటులో ఉన్నాయి`),
      );
    }
    await this.prisma.cartItem.upsert({
      where: { userId_productId: { userId, productId: dto.productId } },
      create: { userId, productId: dto.productId, quantity: dto.quantity },
      update: { quantity: dto.quantity },
    });
    return this.listCart(userId);
  }

  async removeFromCart(userId: string, productId: string) {
    await this.prisma.cartItem.deleteMany({ where: { userId, productId } });
    return this.listCart(userId);
  }

  async listCart(userId: string) {
    const items = await this.prisma.cartItem.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      include: { product: { include: PRODUCT_INCLUDE } },
    });
    const total = items.reduce((sum, item) => sum + item.quantity * item.product.price, 0);
    return { items, total };
  }

  // ---------- Public catalog (no login) ----------

  // A product a visitor may see: active, and either platform-sold or from an approved vendor.
  async getPublicProduct(productId: string): Promise<Product> {
    const found = await this.getProductOrThrow(productId);
    const isPublic = found.isActive && (found.vendorId === null || (await this.isVendorApproved(found.vendorId)));
    if (!isPublic) throw new NotFoundException(bi('This product is not available', 'ఈ ఉత్పత్తి అందుబాటులో లేదు'));
    return found;
  }

  async getPublicReviews(productId: string) {
    await this.getPublicProduct(productId);
    const [reviews, aggregate] = await Promise.all([
      this.prisma.productReview.findMany({
        where: { productId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { user: { select: { id: true, name: true } } },
      }),
      this.prisma.productReview.aggregate({ where: { productId }, _avg: { rating: true }, _count: { _all: true } }),
    ]);
    return { averageRating: aggregate._avg.rating, totalCount: aggregate._count._all, myReview: null, reviews };
  }

  // Prices a cart kept in the visitor's browser, in the same shape as a saved cart so one
  // cart screen serves both. Unavailable products are dropped rather than failing the page.
  async previewGuestCart(dto: GuestCartDto) {
    const merged = new Map<string, number>();
    for (const item of dto.items) merged.set(item.productId, Math.min((merged.get(item.productId) ?? 0) + item.quantity, 999));
    const products = await this.prisma.product.findMany({
      where: { id: { in: [...merged.keys()] }, isActive: true, OR: [{ vendorId: null }, { vendor: { isApproved: true } }] },
      include: PRODUCT_INCLUDE,
    });
    const items = products.map((product) => ({ id: product.id, productId: product.id, quantity: merged.get(product.id)!, product }));
    const total = items.reduce((sum, item) => sum + item.quantity * item.product.price, 0);
    return { items, total };
  }

  // Folds the browser cart into the member's saved cart right after sign-in. Quantities add
  // up, capped at what is in stock; anything no longer sold is skipped.
  async mergeGuestCart(userId: string, dto: GuestCartDto) {
    const incoming = new Map<string, number>();
    for (const item of dto.items) incoming.set(item.productId, (incoming.get(item.productId) ?? 0) + item.quantity);
    const products = await this.prisma.product.findMany({
      where: { id: { in: [...incoming.keys()] }, isActive: true, OR: [{ vendorId: null }, { vendor: { isApproved: true } }] },
    });
    for (const product of products) {
      const existing = await this.prisma.cartItem.findUnique({ where: { userId_productId: { userId, productId: product.id } } });
      const wanted = (existing?.quantity ?? 0) + incoming.get(product.id)!;
      const quantity = Math.min(wanted, Math.max(product.stockQuantity, existing?.quantity ?? 0, 1));
      await this.prisma.cartItem.upsert({
        where: { userId_productId: { userId, productId: product.id } },
        create: { userId, productId: product.id, quantity },
        update: { quantity },
      });
    }
    return this.listCart(userId);
  }

  // ---------- Orders ----------

  async checkout(userId: string, role: Role, dto: CheckoutDto): Promise<Order & { bookings: { id: string; productId: string }[] }> {
    await this.assertMembershipForCheckout(userId, role);
    const cart = await this.prisma.cartItem.findMany({
      where: { userId },
      include: { product: { include: { vendor: { select: { isApproved: true } } } } },
      orderBy: { productId: 'asc' }, // a fixed order, so two checkouts can never wait on each other
    });
    if (cart.length === 0) {
      throw new BadRequestException(bi('Your cart is empty', 'మీ కార్ట్ ఖాళీగా ఉంది'));
    }
    for (const item of cart) {
      if (!item.product.isActive || (item.product.vendor && !item.product.vendor.isApproved)) {
        throw new BadRequestException(
          bi(`"${item.product.name}" is no longer available`, `"${item.product.name}" ఇకపై అందుబాటులో లేదు`),
        );
      }
      if (item.quantity > item.product.stockQuantity) {
        throw new BadRequestException(
          bi(`Not enough stock for "${item.product.name}"`, `"${item.product.name}"కు తగినంత స్టాక్ లేదు`),
        );
      }
    }

    // Booking products (GLT): the member must say what crop it is for, or that they are planning.
    const detailsFor = new Map((dto.bookings ?? []).map((b) => [b.productId, b]));
    const bookingLines = cart.filter((item) => item.product.requiresBookingDetails);
    for (const item of bookingLines) {
      if (!detailsFor.has(item.productId)) {
        throw new BadRequestException(
          bi(`Tell us about your crop for "${item.product.name}" before placing the order`, `ఆర్డర్ చేసే ముందు "${item.product.name}" కోసం మీ పంట వివరాలు చెప్పండి`),
        );
      }
    }

    // Where it goes: a saved address (copied onto the order, so later edits can't move an
    // existing order) — or, for a screen cached from before the address book, plain text.
    let deliveryAddress: string;
    let shippingAddress: Prisma.InputJsonValue | undefined;
    if (dto.addressId) {
      const address = await this.addresses.getOwned(userId, dto.addressId);
      deliveryAddress = formatAddress(address);
      shippingAddress = addressSnapshot(address);
    } else if (dto.deliveryAddress) {
      deliveryAddress = dto.deliveryAddress;
    } else {
      throw new BadRequestException(bi('Choose a delivery address', 'డెలివరీ చిరునామాను ఎంచుకోండి'));
    }
    const paymentMethod = dto.paymentMethod ?? 'UPI';

    const lines = cart.map((item) => ({ item, lineTotal: roundMoney(item.quantity * item.product.price) }));
    const totalAmount = roundMoney(lines.reduce((sum, l) => sum + l.lineTotal, 0));
    // Stock left per product after this order, for the low-stock alerts sent once it is committed.
    const balancesAfter = new Map<string, number>();
    // ORD-HHC0003-20261024-001: the member, the day, which order of theirs that day. Counted before
    // the transaction; if two checkouts of the same member race for one number the unique
    // constraint refuses the second and the whole checkout is simply tried again with the next.
    const buyer = await this.prisma.user.findUnique({ where: { id: userId }, select: { userCode: true } });
    const prefix = numberPrefix('ORD', buyer?.userCode);
    let orderNumber = '';
    const order = await this.runWithOrderNumber(userId, prefix, (n) => {
      orderNumber = n;
      return this.prisma.$transaction(async (tx) => {
      // Take the stock FIRST, one atomic statement per line that only succeeds while enough is
      // there. The earlier check above is just for a friendly message; this is the one that
      // counts — two people buying the last unit at the same moment get exactly one order.
      const balances = new Map<string, number>();
      for (const { item } of lines) {
        const balance = await takeStock(tx, item.productId, item.quantity);
        if (balance === null) {
          throw new BadRequestException(
            bi(`Not enough stock for "${item.product.name}"`, `"${item.product.name}"కు తగినంత స్టాక్ లేదు`),
          );
        }
        balances.set(item.productId, balance);
        balancesAfter.set(item.productId, balance);
      }
      const created = await tx.order.create({
        data: {
          orderNumber,
          farmerId: userId,
          totalAmount,
          deliveryAddress,
          paymentMethod,
          ...(shippingAddress ? { shippingAddress } : {}),
          items: {
            create: lines.map(({ item, lineTotal }) => ({
              productId: item.productId,
              vendorId: item.product.vendorId,
              productName: item.product.name,
              unit: item.product.unit,
              unitPrice: item.product.price,
              quantity: item.quantity,
              lineTotal,
            })),
          },
        },
        include: { items: true },
      });
      for (const { item } of lines) {
        await recordMovement(tx, {
          productId: item.productId,
          type: StockMovementType.SALE,
          quantityChange: -item.quantity,
          balanceAfter: balances.get(item.productId)!,
          reason: `Order ${created.orderNumber}`,
          orderId: created.id,
          actorId: userId,
        });
      }
      const bookings: { id: string; productId: string }[] = [];
      for (const item of bookingLines) {
        const b = detailsFor.get(item.productId)!;
        const existing = b.mode === 'EXISTING_CROP';
        const saved = await tx.productBooking.create({
          data: {
            userId,
            productId: item.productId,
            orderId: created.id,
            mode: b.mode,
            cropName: existing ? b.cropName?.trim() : null,
            cropAge: existing ? b.cropAge?.trim() : null,
            variety: existing ? b.variety?.trim() : null,
            extent: existing ? b.extent?.trim() : null,
            note: b.note?.trim() || null,
          },
          select: { id: true },
        });
        bookings.push({ id: saved.id, productId: item.productId });
      }
      await tx.cartItem.deleteMany({ where: { userId } });
      return Object.assign(created, { bookings });
    }, TX_OPTIONS);
    });

    await this.audit.log({
      actorId: userId,
      action: 'order.place',
      entityType: 'Order',
      entityId: order.id,
      metadata: { orderNumber: order.orderNumber, totalAmount, paymentMethod },
    });
    for (const { item } of lines) {
      const after = balancesAfter.get(item.productId);
      if (after !== undefined) await this.stockAlerts.afterStockTaken(item.productId, after + item.quantity, after);
    }
    await this.notifications.notifyRole(
      Role.ADMINISTRATOR,
      'order.placed',
      bi('New order placed', 'కొత్త ఆర్డర్ చేయబడింది'),
      bi(`${order.orderNumber} — ₹${totalAmount.toFixed(2)} (${paymentMethod})`, `${order.orderNumber} — ₹${totalAmount.toFixed(2)} (${paymentMethod})`),
      '/marketplace/manage/orders',
    );
    return order;
  }

  async listMyOrders(userId: string) {
    return this.prisma.order.findMany({ where: { farmerId: userId }, orderBy: { createdAt: 'desc' }, include: { items: true } });
  }

  async listQueueForAdmin() {
    return this.prisma.order.findMany({
      orderBy: { createdAt: 'desc' },
      include: { items: true, farmer: { select: { id: true, name: true, mobileNumber: true } } },
    });
  }

  async getOrderById(orderId: string, requester: { userId: string; role: Role }) {
    const found = await this.prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!found) throw new NotFoundException(bi('Order not found', 'ఆర్డర్ కనుగొనబడలేదు'));
    const isOwner = found.farmerId === requester.userId;
    const isStaff = requester.role === Role.ADMINISTRATOR || requester.role === Role.SUPPORT_AGENT;
    if (!isOwner && !isStaff) {
      throw new ForbiddenException(bi('You do not have access to this order', 'మీకు ఈ ఆర్డర్‌కు ప్రాప్యత లేదు'));
    }
    return found;
  }

  // Per-line fulfillment visibility only — deliberately does not touch
  // Order.status. An Administrator can still move the whole order to
  // SHIPPED while some lines are still PENDING (stock shortage on the
  // seller's side: what's available ships, the rest waits) — that's the
  // exact scenario this was built for, not a bug to guard against.
  async markItemDispatchStatus(orderId: string, itemId: string, status: DispatchStatus, actorId: string): Promise<Order> {
    const item = await this.prisma.orderItem.findUnique({ where: { id: itemId } });
    if (!item || item.orderId !== orderId) {
      throw new NotFoundException(bi('Order item not found', 'ఆర్డర్ అంశం కనుగొనబడలేదు'));
    }
    if (item.dispatchStatus === status) {
      // Already in that state (a double tap): nothing to change and nobody to notify again.
      const same = await this.prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
      if (!same) throw new NotFoundException(bi('Order not found', 'ఆర్డర్ కనుగొనబడలేదు'));
      return same;
    }
    if (status === DispatchStatus.SENT) {
      // Nothing goes out on a cancelled order, or on a UPI order whose money is not verified yet.
      const order = await this.getOrderOrThrow(orderId);
      if (order.status === OrderStatus.CANCELLED) {
        throw new BadRequestException(bi('This order was cancelled — nothing can be sent', 'ఈ ఆర్డర్ రద్దు చేయబడింది — ఏదీ పంపలేరు'));
      }
      if (order.paymentMethod === 'UPI' && order.paymentStatus !== OrderPaymentStatus.PAID) {
        throw new BadRequestException(
          bi('Verify the UPI payment before sending items', 'వస్తువులు పంపే ముందు UPI చెల్లింపును ధృవీకరించండి'),
        );
      }
    }
    await this.prisma.orderItem.update({ where: { id: itemId }, data: { dispatchStatus: status } });
    await this.audit.log({
      actorId,
      action: 'order.item.dispatch_status.update',
      entityType: 'OrderItem',
      entityId: itemId,
      metadata: { status },
    });
    const updated = await this.prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!updated) throw new NotFoundException(bi('Order not found', 'ఆర్డర్ కనుగొనబడలేదు'));
    // When items go out in parts, say so: how many have gone and that the rest will follow.
    if (status === DispatchStatus.SENT) {
      const sent = updated.items.filter((i) => i.dispatchStatus === DispatchStatus.SENT).length;
      const total = updated.items.length;
      const all = sent === total;
      await this.notifications.create(
        updated.farmerId,
        'order.items_sent',
        all ? bi('All items of your order have been sent', 'మీ ఆర్డర్‌లోని అన్ని వస్తువులు పంపబడ్డాయి') : bi('Part of your order has been sent', 'మీ ఆర్డర్‌లో కొంత భాగం పంపబడింది'),
        all
          ? bi(`${updated.orderNumber}: all ${total} item(s) are on the way`, `${updated.orderNumber}: మొత్తం ${total} వస్తువు(లు) దారిలో ఉన్నాయి`)
          : bi(
              `${updated.orderNumber}: ${sent} of ${total} items sent. The rest will follow as soon as they are available.`,
              `${updated.orderNumber}: ${total}లో ${sent} వస్తువులు పంపబడ్డాయి. మిగతావి అందుబాటులోకి రాగానే వస్తాయి.`,
            ),
        `/marketplace/orders/${orderId}`,
      );
    }
    return updated;
  }

  async confirmOrder(orderId: string, adminId: string): Promise<Order> {
    // A UPI order is only worth packing once the money is verified in the bank.
    const existing = await this.getOrderOrThrow(orderId);
    if (existing.paymentMethod === 'UPI' && existing.paymentStatus !== OrderPaymentStatus.PAID) {
      throw new BadRequestException(
        bi('Verify the UPI payment before confirming this order', 'ఈ ఆర్డర్‌ను ధృవీకరించే ముందు UPI చెల్లింపును ధృవీకరించండి'),
      );
    }
    return this.transitionOrder(orderId, adminId, [OrderStatus.PLACED], OrderStatus.CONFIRMED, 'order.confirm');
  }

  async shipOrder(orderId: string, adminId: string): Promise<Order> {
    return this.transitionOrder(orderId, adminId, [OrderStatus.CONFIRMED], OrderStatus.SHIPPED, 'order.ship');
  }

  async deliverOrder(orderId: string, adminId: string): Promise<Order> {
    let updated = await this.transitionOrder(orderId, adminId, [OrderStatus.SHIPPED], OrderStatus.DELIVERED, 'order.deliver');
    // Cash on Delivery: the cash is collected at the door, so a delivered COD order is paid.
    if (updated.paymentMethod === 'COD' && updated.paymentStatus !== OrderPaymentStatus.PAID) {
      updated = await this.prisma.order.update({
        where: { id: orderId },
        data: { paymentStatus: OrderPaymentStatus.PAID, paymentVerifiedAt: new Date(), paymentVerifiedBy: adminId },
        include: { items: true },
      });
    }
    await this.notifications.create(
      updated.farmerId,
      'order.delivered',
      bi('Your order was delivered', 'మీ ఆర్డర్ డెలివరీ చేయబడింది'),
      bi(`${updated.orderNumber} has been delivered`, `${updated.orderNumber} డెలివరీ చేయబడింది`),
      `/marketplace/orders/${orderId}`,
    );
    return updated;
  }

  // Restocks every line item — a cancellation before delivery means the
  // reserved inventory goes back on the shelf.
  async cancelOrder(orderId: string, adminId: string): Promise<Order> {
    const existing = await this.getOrderOrThrow(orderId);
    if (existing.status === OrderStatus.DELIVERED || existing.status === OrderStatus.CANCELLED) {
      throw new BadRequestException(
        bi(`Cannot cancel an order in ${existing.status} status`, `${existing.status} స్థితిలో ఉన్న ఆర్డర్‌ను రద్దు చేయలేరు`),
      );
    }
    const items = await this.prisma.orderItem.findMany({ where: { orderId } });
    const restocked: { productId: string; before: number; after: number }[] = [];
    const updated = await this.prisma.$transaction(async (tx) => {
      // Only one caller can win this switch, so a double click or two administrators cannot
      // put the same units back on the shelf twice.
      const flipped = await tx.order.updateMany({
        where: { id: orderId, status: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] } },
        data: { status: OrderStatus.CANCELLED },
      });
      if (flipped.count === 0) {
        throw new BadRequestException(bi('This order was already cancelled or delivered', 'ఈ ఆర్డర్ ఇప్పటికే రద్దు చేయబడింది లేదా డెలివరీ అయింది'));
      }
      for (const item of items) {
        const balance = await giveStock(tx, item.productId, item.quantity);
        restocked.push({ productId: item.productId, before: balance - item.quantity, after: balance });
        await recordMovement(tx, {
          productId: item.productId,
          type: StockMovementType.CANCEL_RESTOCK,
          quantityChange: item.quantity,
          balanceAfter: balance,
          reason: `Order ${existing.orderNumber} cancelled`,
          orderId,
          actorId: adminId,
        });
      }
      return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    }, TX_OPTIONS);
    await this.audit.log({ actorId: adminId, action: 'order.cancel', entityType: 'Order', entityId: orderId });
    for (const r of restocked) await this.stockAlerts.afterStockGiven(r.productId, r.before, r.after);
    await this.notifications.create(
      updated.farmerId,
      'order.cancelled',
      bi('Your order was cancelled', 'మీ ఆర్డర్ రద్దు చేయబడింది'),
      bi(`${updated.orderNumber} was cancelled`, `${updated.orderNumber} రద్దు చేయబడింది`),
      `/marketplace/orders/${orderId}`,
    );
    return updated;
  }

  private async transitionOrder(
    orderId: string,
    adminId: string,
    allowed: OrderStatus[],
    next: OrderStatus,
    action: string,
  ): Promise<Order> {
    const existing = await this.getOrderOrThrow(orderId);
    if (!allowed.includes(existing.status)) {
      throw new BadRequestException(
        bi(`Cannot move an order from ${existing.status} to ${next}`, `ఆర్డర్‌ను ${existing.status} నుండి ${next}కు తరలించలేరు`),
      );
    }
    const updated = await this.prisma.order.update({ where: { id: orderId }, data: { status: next }, include: { items: true } });
    await this.audit.log({ actorId: adminId, action, entityType: 'Order', entityId: orderId });
    return updated;
  }

  private async getOrderOrThrow(orderId: string): Promise<Order> {
    const found = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!found) throw new NotFoundException(bi('Order not found', 'ఆర్డర్ కనుగొనబడలేదు'));
    return found;
  }

  // Runs an order-placing step with the next free readable number, trying the following one if the
  // same member's other checkout took it at the same moment. Nothing from a failed attempt remains
  // (the step is one transaction).
  private async runWithOrderNumber<T>(userId: string, prefix: string, step: (orderNumber: string) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < MAX_NUMBER_ATTEMPTS; attempt++) {
      const so_far = await this.prisma.order.count({ where: { farmerId: userId, orderNumber: { startsWith: prefix } } });
      try {
        return await step(withSequence(prefix, so_far + 1 + attempt));
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    return step(`${prefix}${crypto.randomBytes(3).toString('hex').toUpperCase()}`);
  }

  // ---------- Reviews ----------

  async submitReview(productId: string, userId: string, dto: SubmitReviewDto) {
    await this.getProductOrThrow(productId);
    const review = await this.prisma.productReview.upsert({
      where: { productId_userId: { productId, userId } },
      create: { productId, userId, rating: dto.rating, comment: dto.comment },
      update: { rating: dto.rating, comment: dto.comment },
    });
    await this.audit.log({ actorId: userId, action: 'product.review.submit', entityType: 'Product', entityId: productId });
    return review;
  }

  async getReviews(productId: string, userId: string) {
    const [reviews, aggregate, mine] = await Promise.all([
      this.prisma.productReview.findMany({
        where: { productId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { user: { select: { id: true, name: true } } },
      }),
      this.prisma.productReview.aggregate({ where: { productId }, _avg: { rating: true }, _count: { _all: true } }),
      this.prisma.productReview.findUnique({ where: { productId_userId: { productId, userId } } }),
    ]);
    return {
      averageRating: aggregate._avg.rating,
      totalCount: aggregate._count._all,
      myReview: mine ? { rating: mine.rating, comment: mine.comment } : null,
      reviews,
    };
  }

  // ---------- Wishlist ----------

  async toggleWishlist(productId: string, userId: string): Promise<{ wishlisted: boolean }> {
    const existing = await this.prisma.productWishlist.findUnique({ where: { productId_userId: { productId, userId } } });
    if (existing) {
      await this.prisma.productWishlist.delete({ where: { id: existing.id } });
      return { wishlisted: false };
    }
    await this.getProductOrThrow(productId);
    await this.prisma.productWishlist.create({ data: { productId, userId } });
    return { wishlisted: true };
  }

  // Adds every still-sold product in the list; ones already hearted, and ones no longer sold, are
  // skipped quietly.
  async mergeWishlist(userId: string, productIds: string[]) {
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, isActive: true, OR: [{ vendorId: null }, { vendor: { isApproved: true } }] },
      select: { id: true },
    });
    if (products.length > 0) {
      await this.prisma.productWishlist.createMany({ data: products.map((p) => ({ productId: p.id, userId })), skipDuplicates: true });
    }
    return this.listWishlist(userId);
  }

  async listWishlist(userId: string) {
    const rows = await this.prisma.productWishlist.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { product: { include: PRODUCT_INCLUDE } },
    });
    return rows.map((r) => r.product);
  }
}
