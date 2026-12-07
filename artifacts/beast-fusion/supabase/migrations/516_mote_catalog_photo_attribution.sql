begin;

alter table public.bf_commons_art_attributions
  drop constraint if exists bf_commons_art_attributions_source_provider_check,
  drop constraint if exists bf_commons_art_attributions_source_page_url_check,
  drop constraint if exists bf_commons_art_attributions_source_image_url_check,
  drop constraint if exists bf_commons_art_attributions_license_url_check,
  drop constraint if exists bf_commons_art_attributions_license_name_check;

alter table public.bf_commons_art_attributions
  add constraint bf_commons_art_attributions_source_provider_check
    check (source_provider in ('wikimedia_commons','inaturalist','pixabay','mote')),
  add constraint bf_commons_art_attributions_source_page_url_check
    check (
      (source_provider='wikimedia_commons' and source_page_url ~ '^https://commons\.wikimedia\.org/wiki/File:')
      or (source_provider='inaturalist' and source_page_url ~ '^https://www\.inaturalist\.org/observations/[0-9]+$')
      or (source_provider='pixabay' and source_page_url ~ '^https://pixabay\.com/(photos|en)/')
      or (source_provider='mote' and source_page_url ~ '^https://mote\.org/animal-encyclopedia/[a-z0-9-]+/?$')
    ),
  add constraint bf_commons_art_attributions_source_image_url_check
    check (
      (source_provider='wikimedia_commons' and source_image_url ~ '^https://upload\.wikimedia\.org/')
      or (source_provider='inaturalist' and source_image_url ~* '^https://inaturalist-open-data\.s3\.amazonaws\.com/photos/[0-9]+/large\.(jpg|jpeg|png|webp)$')
      or (source_provider='pixabay' and source_image_url ~ '^https://pixabay\.com/get/')
      or (source_provider='mote' and source_image_url ~ '^https://mote\.org/wp-content/uploads/[0-9]{4}/[0-9]{2}/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$')
    ),
  add constraint bf_commons_art_attributions_license_url_check
    check (
      license_url ~ '^https://(creativecommons\.org|commons\.wikimedia\.org|en\.wikipedia\.org)/'
      or license_url ~ '^https://help\.inaturalist\.org/'
      or license_url = 'https://pixabay.com/service/terms/'
      or (source_provider='mote' and license_url = 'https://mote.org/about/terms-of-use')
    ),
  add constraint bf_commons_art_attributions_license_name_check
    check (
      license_name in (
        'Public domain','CC0',
        'CC BY (see source page for version)',
        'CC BY-SA (see source page for version)',
        'Pixabay Content License',
        'Mote written permission'
      )
      or license_name ~ '^CC BY(-SA)? [0-9]+(\.[0-9]+)?$'
    );

notify pgrst,'reload schema';
commit;
