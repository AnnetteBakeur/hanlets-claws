import { ArrowRight } from 'lucide-react';

const GEL_TABS_AFFILIATE_URL = 'https://link.amazon/B07a8tqf4';

const translations = {
  fr: {
    title: 'Pose & dépose',
    heading: 'Autocollants adhésifs',
    description: 'Voici les autocollants que je recommande pour fixer vos press-on nails.',
    disclosure: 'Publicité · Lien affilié Amazon',
    action: 'Voir les autocollants sur Amazon',
    comingSoon: 'Le reste du guide de pose et de dépose est en cours de création.'
  },
  en: {
    title: 'Application & Removal',
    heading: 'Adhesive gel tabs',
    description: 'These are the gel tabs I recommend for applying your press-on nails.',
    disclosure: 'Ad · Amazon affiliate link',
    action: 'Shop the gel tabs on Amazon',
    comingSoon: 'The rest of the application and removal guide is currently in the making.'
  }
};

export default function ApplicationRemovalPage({ language = 'fr' }) {
  const text = translations[language] || translations.fr;

  return (
    <main className="ab-application-page">
      <div className="ab-application-container">
        <h1 className="ab-application-title">{text.title}</h1>

        <section className="ab-application-products">

  <h2 className="ab-application-section-title">
    {language === 'fr'
      ? 'Les produits que je recommande'
      : 'Products I recommend'}
  </h2>

  <article className="ab-application-recommendation">

    <img
      src="/images/gel-tabs.png"
      alt={text.heading}
      className="ab-application-product-image"
    />

    <div className="ab-application-product-content">

      <div className="ab-application-copy">
        <h3>{text.heading}</h3>
        <p>{text.description}</p>
      </div>

      <div className="ab-application-action">
        <p className="ab-application-disclosure">
          {text.disclosure}
        </p>

        <a
          href={GEL_TABS_AFFILIATE_URL}
          target="_blank"
          rel="noopener noreferrer sponsored"
        >
          <span>{text.action}</span>
          <ArrowRight size={18} />
        </a>
      </div>

    </div>

  </article>
</section>

<p className="ab-amazon-notice">
  {language === 'fr'
    ? 'En tant que Partenaire Amazon, je réalise un bénéfice sur les achats remplissant les conditions requises.'
    : 'As an Amazon Associate, I earn from qualifying purchases.'}
</p>

        <p className="ab-application-coming-soon">{text.comingSoon}</p>
      </div>
    </main>
  );
}
