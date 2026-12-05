/// <reference path="../pb_data/types.d.ts" />

// Fitnessprogress: Nutzerkonten ohne Selbstregistrierung und ein Datensatz pro Nutzer mit dem kompletten App-Stand.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.createRule = null // nur der Admin legt Nutzer im Dashboard an
    users.authToken.duration = 90 * 24 * 60 * 60 // 90 Tage angemeldet bleiben (wird beim App-Start verlängert)
    app.save(users)

    const owner = 'user = @request.auth.id'
    const collection = new Collection({
      type: 'base',
      name: 'fitness_data',
      listRule: owner,
      viewRule: owner,
      createRule: '@request.auth.id != "" && user = @request.auth.id',
      updateRule: owner + ' && (@request.body.user:isset = false || @request.body.user = @request.auth.id)',
      deleteRule: null,
      fields: [
        { name: 'user', type: 'relation', required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: 'data', type: 'json', maxSize: 20 * 1024 * 1024 },
        { name: 'client_updated', type: 'number', onlyInt: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_fitness_data_user ON fitness_data (user)'],
    })
    app.save(collection)

    const settings = app.settings()
    settings.meta.appName = 'Fitnessprogress'
    settings.meta.appURL = 'https://fitness.mahlerapps.de'
    // Caddy davor: echte Client-IP für das Rate-Limit verwenden
    settings.trustedProxy.headers = ['X-Forwarded-For']
    settings.trustedProxy.useLeftmostIP = false
    settings.rateLimits.enabled = true
    app.save(settings)
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId('fitness_data'))
  },
)
