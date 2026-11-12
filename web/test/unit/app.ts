import { page, userEvent, type Locator } from 'vitest/browser';

declare module 'vitest/browser' {
  interface LocatorSelectors {
    getByAssetId(id?: string): Locator;
  }
}

export const createApp = () => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const main = page.getByRole('main');

  const sidebar = page.getByTestId('sidebar-parent');
  const searchFilters = page.getByRole('listbox').first();
  const tagsSection = () => page.getByTestId('search-tags-section');

  return {
    toast: (text: string | RegExp) => page.getByText(text, { exact: true }),
    sidebar: {
      root: sidebar,
      links: sidebar.getByRole('link'),
    },
    gallery: {
      thumbnails: page.getByAssetId(),
      thumbnail: (asset: { id: string }) => page.getByAssetId(asset.id),
      select: async (asset: { id: string }) => {
        (page.getByAssetId(asset.id).element() as HTMLElement).focus();
        await userEvent.keyboard('x');
      },
    },
    search: {
      filters: searchFilters,
      openFilter: async (name: string) => {
        await page.getByRole('combobox', { name: 'search_your_photos' }).click();
        await searchFilters.getByRole('button', { name, exact: true }).click();
      },
      submit: () => searchFilters.getByRole('button', { name: 'search', exact: true }).click(),
      pick: async (label: string, option: string) => {
        await searchFilters.getByRole('combobox', { name: label, exact: true }).click();
        await page.getByRole('option', { name: option, exact: true }).click();
      },
      tags: {
        section: tagsSection,
        chip: (name: string) => tagsSection().getByRole('button', { name, exact: true }),
        untaggedButton: () => tagsSection().getByRole('button', { name: 'untagged', exact: true }),
      },
    },
    admin: {
      maintenance: {
        restoreBackupButton: page.getByRole('button', { name: /^admin\.maintenance_restore_database_backup/ }),
      },
      settings: {
        open: (title: string) => page.getByRole('button', { name: title, exact: false }).click(),
        numberInput: page.getByRole('spinbutton'),
      },
    },
    albums: {
      createAlbumButton: button('create_album'),
      card: (name: string) => main.getByTestId('album-card').filter({ has: page.getByTitle(name, { exact: true }) }),
    },
    album: {
      descriptionInput: page.getByTestId('autogrow-textarea'),
      commentsButton: (count: number) => button(String(count)),
      activity: {
        commentMenu: (index: number) => button('comment_options').nth(index),
        removeMenuItem: page.getByRole('menuitem', { name: 'remove', exact: true }),
      },
    },
    trash: {
      emptyTrashButton: button('empty_trash'),
      restoreAllButton: button('restore_all'),
    },
    auth: {
      input: (label: string) => page.getByLabelText(label, { exact: true }),
      changePasswordButton: button('to_change_password'),
      text: (text: string) => page.getByText(text, { exact: true }),
    },
    settings: {
      manageOauthAccountLink: page.getByRole('link', { name: 'manage_oauth_account', exact: true }),
      section: (title: string) => page.getByRole('button', { name: new RegExp(`^${title}`) }),
      switch: (label: string) => main.getByRole('switch', { name: label, exact: true }),
      saveButton: button('save'),
    },
    people: {
      manage: {
        hideButtons: page.getByRole('button', { name: 'hide_named_person' }),
        hidden: page.getByRole('button', { pressed: true }),
        doneButton: button('done'),
      },
    },
  };
};

export type App = ReturnType<typeof createApp>;
