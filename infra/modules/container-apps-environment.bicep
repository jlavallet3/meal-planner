@description('Azure region for the Container Apps environment.')
param location string

@description('Container Apps environment name.')
param name string

@description('Log Analytics customer ID used as the environment log destination.')
param logAnalyticsCustomerId string

@secure()
@description('Log Analytics shared key. Required by the Container Apps environment log configuration.')
param logAnalyticsSharedKey string

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: name
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalyticsCustomerId
        sharedKey: logAnalyticsSharedKey
      }
    }
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
    zoneRedundant: false
  }
}

output id string = environment.id
output name string = environment.name
output defaultDomain string = environment.properties.defaultDomain
