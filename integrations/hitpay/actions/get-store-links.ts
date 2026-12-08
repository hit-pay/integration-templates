import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({});

const LinkFields = {
    title: z.string(),
    link: z.string().describe('Relative store path for page/category ("/about-us"), mailto:/tel: for email/phone, or an https URL.'),
    type: z.string().describe('page, category, facebook, instagram, twitter, tiktok, linkedin, email, phone, whatsapp, telegram or link.'),
    icon: z.string().optional(),
    id: z.string().optional()
};

const GrandchildLinkSchema = z.object(LinkFields).passthrough();
const ChildLinkSchema = z.object({ ...LinkFields, children: z.array(GrandchildLinkSchema).optional() }).passthrough();
const NavigationLinkSchema = z
    .object({ ...LinkFields, children: z.array(ChildLinkSchema).optional().describe('Sub-menu items (up to two nested levels).') })
    .passthrough();
const LinkSchema = z.object(LinkFields).passthrough();

const FooterLinkSchema = z
    .object({
        enabled: z.boolean().describe('Whether this footer column is shown.'),
        title: z.string().describe('Footer column heading; empty when not set.'),
        menus: z.array(LinkSchema)
    })
    .passthrough();

const OutputSchema = z
    .object({
        navigation_menus: z.array(NavigationLinkSchema).describe('Header navigation menu.'),
        footer_link_1: FooterLinkSchema.describe('First footer link column.'),
        footer_link_2: FooterLinkSchema.describe('Second footer link column.'),
        social_menus: z.array(LinkSchema).describe('Social media icons in the footer.'),
        link_in_bio: z
            .object({
                enabled: z.boolean(),
                icon_links: z.array(LinkSchema),
                button_links: z.array(LinkSchema)
            })
            .passthrough()
            .describe('Link-in-bio page: icon links and button links.')
    })
    .passthrough();

const action = createAction({
    description:
        'Get the menus and links of the HitPay online store from the published theme: header navigation (with sub-menus), the two footer link columns, footer social media icons and the link-in-bio page. Returns empty menus when no theme is published. Use it before update-store-links, which replaces each list you send, so you can add or remove one item and send the whole list back. Read-only.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/store-links
        const response = await nango.get({
            endpoint: '/v1/store-links',
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
