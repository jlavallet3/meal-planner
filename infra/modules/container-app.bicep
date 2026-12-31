@description('Azure region for the container app.')
param location string

@description('Container App name.')
param name string

@description('Resource ID of the shared Container Apps environment.')
param environmentId string

@description('Fully qualified container image, including the commit SHA tag.')
param containerImage string

@description('Set true when this app already exists so a later custom domain and certificate stay bound.')
param containerAppExists bool = false

@description('SQLite stays inside the container for 0.1.0.')
param databaseUrl string = 'sqlite:////data/meal_planner.db'

@description('Foundry stays off in both environments for 0.1.0.')
param foundryEnabled string = 'false'

// Redeploying a Container App is a declared goal state. If customDomains is
// omitted or set to [], Azure removes a domain that was added later in the
// portal. Copy the current bindings forward when the app already exists.
resource existingApp 'Microsoft.App/containerApps@2024-03-01' existing = if (containerAppExists) {
  name: name
}

var preservedCustomDomains = containerAppExists ? (existingApp!.properties.configuration.ingress.?customDomains ?? []) : []

resource containerApp 'Microsoft.App/containerApps@2024-03-01' = {
  name: name
  location: location
  properties: {
    managedEnvironmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        allowInsecure: false
        targetPort: 8000
        transport: 'auto'
        customDomains: preservedCustomDomains
      }
    }
    template: {
      containers: [
        {
          name: 'meal-planner'
          image: containerImage
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            {
              name: 'FOUNDRY_ENABLED'
              value: foundryEnabled
            }
            {
              name: 'DATABASE_URL'
              value: databaseUrl
            }
            {
              name: 'STATIC_DIR'
              value: '/app/static'
            }
            {
              name: 'DEFAULT_HOUSEHOLD_SLUG'
              value: 'demo'
            }
          ]
          probes: [
            {
              type: 'Liveness'
              httpGet: {
                path: '/api/health'
                port: 8000
                scheme: 'HTTP'
              }
              initialDelaySeconds: 10
              periodSeconds: 20
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/api/health'
                port: 8000
                scheme: 'HTTP'
              }
              initialDelaySeconds: 5
              periodSeconds: 10
            }
            {
              type: 'Startup'
              httpGet: {
                path: '/api/health'
                port: 8000
                scheme: 'HTTP'
              }
              initialDelaySeconds: 3
              periodSeconds: 5
              failureThreshold: 12
            }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 1
        rules: [
          {
            name: 'http-scaler'
            http: {
              metadata: {
                concurrentRequests: '20'
              }
            }
          }
        ]
      }
    }
  }
}

output id string = containerApp.id
output name string = containerApp.name
output fqdn string = containerApp.properties.configuration.ingress.fqdn
