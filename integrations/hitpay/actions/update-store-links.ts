import { z } from 'zod';
import { createAction } from 'nango';

import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const SocialTypeSchema = z.enum(['facebook', 'instagram', 'twitter', 'tiktok', 'linkedin', 'email', 'phone', 'whatsapp', 'telegram', 'link']);
const NavigationTypeSchema = z.enum([
    'page',
    'category',
    'facebook',
    'instagram',
    'twitter',
    'tiktok',
    'linkedin',
    'email',
    'phone',
    'whatsapp',
    'telegram',
    'link'
]);
const MAX_ITEMS = 50;

const LINK_FORMATS =
    'page/category: relative store path starting with "/", e.g. "/shop", "/categories" or "/" + page_path from list-store-pages ("/about-us"). email: "mailto:hello@example.com". phone: "tel:+6591234567". whatsapp: https URL on wa.me or whatsapp.com. facebook: facebook.com, fb.com or fb.me URL. instagram: instagram.com URL. twitter: twitter.com or x.com URL. tiktok: tiktok.com URL. linkedin: linkedin.com URL. telegram: t.me, telegram.me or telegram.org URL. link: any http(s) URL.';

function linkFields<T extends z.ZodTypeAny>(type: T) {
    return {
        title: z.string().min(1).max(255).describe('Text shown for the link.'),
        link: z.string().min(1).describe(`Target, which must match type. ${LINK_FORMATS}`),
        type: type.describe('Link type; link must be in the matching format.'),
        icon: z.string().max(64).optional().describe('Icon name (letters, digits, _ - /, up to 39 characters). Defaults to the type, e.g. "instagram".'),
        id: z.string().max(64).nullable().optional().describe('Your own stable key for the item, kept as sent. Example: "about"')
    };
}

const NavigationGrandchildSchema = z.object(linkFields(NavigationTypeSchema));
const NavigationChildSchema = z.object({
    ...linkFields(NavigationTypeSchema),
    children: z.array(NavigationGrandchildSchema).max(MAX_ITEMS).optional().describe('Third-level items (no deeper children).')
});
const NavigationItemSchema = z.object({
    ...linkFields(NavigationTypeSchema),
    children: z.array(NavigationChildSchema).max(MAX_ITEMS).optional().describe('Sub-menu items, up to 50.')
});
const MenuItemSchema = z.object(linkFields(NavigationTypeSchema));
const SocialItemSchema = z.object(linkFields(SocialTypeSchema));

const FooterLinkInputSchema = z.object({
    enabled: z.boolean().optional().describe('Show or hide this footer column.'),
    title: z.string().max(255).nullable().optional().describe('Footer column heading. null or "" clears it.'),
    menus: z.array(MenuItemSchema).max(MAX_ITEMS).optional().describe('Replaces all links in this column, up to 50. Children are not allowed.')
});

const InputSchema = z
    .object({
        navigation_menus: z
            .array(NavigationItemSchema)
            .max(MAX_ITEMS)
            .optional()
            .describe('Replaces the whole header navigation menu, up to 50 items, each with up to two nested levels of children.'),
        footer_link_1: FooterLinkInputSchema.optional().describe('First footer link column. Only the fields you pass change.'),
        footer_link_2: FooterLinkInputSchema.optional().describe('Second footer link column. Only the fields you pass change.'),
        social_menus: z
            .array(SocialItemSchema)
            .max(MAX_ITEMS)
            .optional()
            .describe('Replaces all footer social media icons, up to 50. Types page and category are not allowed here.'),
        link_in_bio: z
            .object({
                enabled: z.boolean().optional().describe('Turn the link-in-bio page on or off.'),
                icon_links: z.array(MenuItemSchema).max(MAX_ITEMS).optional().describe('Replaces all icon links, up to 50.'),
                button_links: z.array(MenuItemSchema).max(MAX_ITEMS).optional().describe('Replaces all button links, up to 50.')
            })
            .optional()
            .describe('Link-in-bio page. Only the fields you pass change.'),
        ...IdempotencyKeyInput
    })
    .refine(
        (input) =>
            input.navigation_menus !== undefined ||
            input.footer_link_1 !== undefined ||
            input.footer_link_2 !== undefined ||
            input.social_menus !== undefined ||
            input.link_in_bio !== undefined,
        { message: 'Pass at least one of navigation_menus, footer_link_1, footer_link_2, social_menus or link_in_bio.' }
    );

const LinkFields = {
    title: z.string(),
    link: z.string(),
    type: z.string(),
    icon: z.string().optional(),
    id: z.string().optional()
};

const GrandchildLinkSchema = z.object(LinkFields).passthrough();
const ChildLinkSchema = z.object({ ...LinkFields, children: z.array(GrandchildLinkSchema).optional() }).passthrough();
const NavigationLinkSchema = z.object({ ...LinkFields, children: z.array(ChildLinkSchema).optional() }).passthrough();
const LinkSchema = z.object(LinkFields).passthrough();

const FooterLinkSchema = z
    .object({
        enabled: z.boolean(),
        title: z.string(),
        menus: z.array(LinkSchema)
    })
    .passthrough();

const OutputSchema = z
    .object({
        navigation_menus: z.array(NavigationLinkSchema).describe('Header navigation menu.'),
        footer_link_1: FooterLinkSchema,
        footer_link_2: FooterLinkSchema,
        social_menus: z.array(LinkSchema).describe('Social media icons in the footer.'),
        link_in_bio: z
            .object({
                enabled: z.boolean(),
                icon_links: z.array(LinkSchema),
                button_links: z.array(LinkSchema)
            })
            .passthrough()
    })
    .passthrough();

const action = createAction({
    description:
        'Update the menus and links of the HitPay online store: header navigation, the two footer link columns, footer social media icons and the link-in-bio page. Pass at least one of them; the ones you omit stay as they are. Each list you send (navigation_menus, social_menus, a footer column\'s menus, icon_links, button_links) replaces that whole list, so to add or remove one item, read it with get-store-links first and send the full list back. Each item needs title, link and type, and the link must match the type (e.g. page links are store paths like "/about-us"; instagram links must be instagram.com URLs). Changes go live on the published theme at once and are copied to the draft theme. Fails with 422 when the store has no published theme. Returns all store links after the update.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:update'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, ...links } = input;

        // https://docs.hitpayapp.com/apis/overview — PUT /v1/store-links
        const response = await nango.put({
            endpoint: '/v1/store-links',
            data: Object.fromEntries(Object.entries(links).filter(([, value]) => value !== undefined)),
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
